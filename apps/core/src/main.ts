// Runs Core. With `--dev` it is Workstation Dev's (scripts/dev.ts): the web dev server (Vite) serves the web app and
// proxies to Core, and login links point there; without it, Core serves the built web app itself, with `--page` at the page's own port too.
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { StorageTooNew } from "./conversation/host/open.ts";
import { startCore } from "./core.ts";
import { finishRestore } from "./lifecycle/restore.ts";
import { DEFAULT_PORT, DEV_NAME, PAGE_PORT } from "./shared/address.ts";
import { COPY } from "./shared/copy.ts";
import { forgetLittleMemory } from "./shared/little-memory.ts";
import { APP } from "./storage/app.ts";
import { isUsual, resolveHome } from "./storage/home.ts";
import { CoreAlreadyRunning } from "./storage/lock.ts";
import { SHIPPED_STUDIOS } from "./studios/manifest.ts";

forgetLittleMemory();

const { values } = parseArgs({
  options: {
    port: { type: "string" },
    dev: { type: "boolean", default: false },
    page: { type: "boolean", default: false },
  },
});

const port = Number(
  values.port ?? process.env.WORKSTATION_CORE_PORT ?? DEFAULT_PORT,
);
const pagePort = Number(process.env.WORKSTATION_WEB_PORT ?? PAGE_PORT);
// Dev signs in every browser by itself, so it never runs on the owner's data, nor from the installed app.
if (values.dev && (APP !== undefined || isUsual(resolveHome()))) {
  console.error(
    "core: --dev needs data of its own. Start it with: mise run dev",
  );
  process.exit(1);
}
const webOrigin = values.dev ? `http://${DEV_NAME}:${pagePort}` : undefined;

// WORKSTATION_SCRIPTED=1 starts with the scripted stub model (`$ui-showcase`, trigger phrases) instead of the echo model.
const scripted = process.env.WORKSTATION_SCRIPTED === "1";
const tokensPerSecond = Number(process.env.WORKSTATION_STUB_TPS ?? 60);

try {
  // Before anything makes an empty folder where the owner's was.
  await finishRestore(resolveHome());
  const core = await startCore({
    port,
    scripted,
    stubTokensPerSecond: tokensPerSecond,
    // A preview (scripts/preview.ts) runs on a copy of the owner's data: it leaves interrupted turns alone.
    studios: { shipped: SHIPPED_STUDIOS },
    ...(values.page ? { pagePort } : {}),
    resume: process.env.WORKSTATION_NO_RESUME !== "1",
    ...(webOrigin === undefined
      ? { webDist: fileURLToPath(new URL("../../web/dist", import.meta.url)) }
      : { webOrigin }),
  });
  console.log(
    `core: listening on ${core.url} (pid ${process.pid}; your folder ${core.data.root}, this machine's in ${core.home.root})`,
  );
  console.log(
    `core: open this one-time login link within 5 minutes: ${core.loginLink()}`,
  );
  console.log(
    `core: for another link, run \`${APP === undefined ? "node apps/core/src/cli/workstation.ts login" : "workstation login"}\``,
  );
  const stop = (signal: string) => {
    console.log(`core: ${signal}, stopping`);
    void core.close().then(() => process.exit(0));
  };
  // SIGTERM (node --watch, systemd, scripts/merge-dev.ts) and SIGUSR2 stop gracefully: no new turns, running ones get
  // up to WORKSTATION_DRAIN_SECONDS (90) to end; one still running then continues when Core starts again. A second
  // signal, or Ctrl-C, stops at once.
  const drainMs = Number(process.env.WORKSTATION_DRAIN_SECONDS ?? 90) * 1000;
  let draining = false;
  const drain = (signal: string) => {
    if (draining) return stop(signal);
    draining = true;
    console.log(`core: ${signal}, finishing running turns before stopping`);
    void core.drain(drainMs).then((left) => {
      if (left.length > 0)
        console.log(
          `core: ${left.length} turn${left.length === 1 ? "" : "s"} still running, continued on the next start`,
        );
      stop(signal);
    });
  };
  // The Workstation that made the copy takes it away then (previews/copy.ts).
  if (COPY !== undefined)
    setInterval(() => {
      if (core.unused()) stop("nobody uses it");
    }, 60_000).unref();
  process.once("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => drain("SIGTERM"));
  process.on("SIGUSR2", () => drain("SIGUSR2"));
} catch (error) {
  if (error instanceof CoreAlreadyRunning || error instanceof StorageTooNew) {
    console.error(`core: ${error.message}`);
    process.exit(1);
  }
  throw error;
}
