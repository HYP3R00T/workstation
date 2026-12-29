// Runs Core. With `--dev` it is Workstation Dev's (dev/): the web dev server (Vite) serves the web app and
// proxies to Core, and login links point there; without it, Core serves the built web app itself, with `--page` at the page's own port too.
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  DEFAULT_PORT,
  DEV_NAME,
  HOME_PORT,
  PAGE_PORT,
} from "./base/shared/address.ts";
import { forgetLittleMemory } from "./base/shared/little-memory.ts";
import { APP } from "./base/storage/app.ts";
import { isUsual, resolveHome } from "./base/storage/home.ts";
import { DamagedFile } from "./base/storage/json-file.ts";
import { CoreAlreadyRunning } from "./base/storage/lock.ts";
import { StorageTooNew } from "./conversation/host/open.ts";
import { startCore } from "./core.ts";
import type { RunningCore } from "./core-types.ts";
import { finishRestore } from "./install/lifecycle/restore.ts";

forgetLittleMemory();

let core: RunningCore | undefined;
// The last net: work in the background that failed, and that nobody listened to, does not end Core and all it runs.
process.on("unhandledRejection", (error) => {
  if (core === undefined) console.error("core: background work failed", error);
  else core.log.error("background work failed", { error });
});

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
    "core: --dev needs data of its own. Start it with: mise run dev:core",
  );
  process.exit(1);
}
const webOrigin = values.dev ? `http://${DEV_NAME}:${pagePort}` : undefined;

// WORKSTATION_SCRIPTED=1 starts with the scripted stub model (trigger phrases) instead of the echo model.
const scripted = process.env.WORKSTATION_SCRIPTED === "1";
const tokensPerSecond = Number(process.env.WORKSTATION_STUB_TPS ?? 60);

try {
  // Before anything makes an empty folder where the owner's was.
  await finishRestore(resolveHome());
  const running = await startCore({
    port,
    scripted,
    stubTokensPerSecond: tokensPerSecond,
    ...(values.page ? { pagePort } : {}),
    // Beside the installed one, which may have the usual port.
    ...(values.dev ? { homePort: HOME_PORT + 1 } : {}),
    ...(webOrigin === undefined
      ? { webDist: fileURLToPath(new URL("../../web/dist", import.meta.url)) }
      : { webOrigin }),
  });
  core = running;
  console.log(
    `core: listening on ${running.url} (pid ${process.pid}; your folder ${running.data.root}, this machine's in ${running.home.root})`,
  );
  console.log(
    `core: open this one-time login link within 5 minutes: ${running.loginLink()}`,
  );
  console.log(
    `core: for another link, run \`${APP === undefined ? "node apps/core/src/cli/workstation.ts login" : "workstation login"}\``,
  );
  const stop = (signal: string) => {
    console.log(`core: ${signal}, stopping`);
    running.close().then(
      () => process.exit(0),
      (error: unknown) => {
        console.error("core: could not stop as it should", error);
        process.exit(1);
      },
    );
  };
  // SIGTERM (node --watch, systemd, cli/merge-dev.ts) and SIGUSR2 stop gracefully: no new turns, running ones get
  // up to WORKSTATION_DRAIN_SECONDS (90) to end; one still running then continues when Core starts again. A second
  // signal, or Ctrl-C, stops at once.
  const drainMs = Number(process.env.WORKSTATION_DRAIN_SECONDS ?? 90) * 1000;
  let draining = false;
  const drain = (signal: string) => {
    if (draining) return stop(signal);
    draining = true;
    console.log(`core: ${signal}, finishing running turns before stopping`);
    running
      .drain(drainMs)
      .then((left) => {
        if (left.length > 0)
          console.log(
            `core: ${left.length} turn${left.length === 1 ? "" : "s"} still running, continued on the next start`,
          );
      })
      .catch((error: unknown) =>
        running.log.warn("could not finish the running turns", { error }),
      )
      .finally(() => stop(signal));
  };
  process.once("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => drain("SIGTERM"));
  process.on("SIGUSR2", () => drain("SIGUSR2"));
} catch (error) {
  const plain = [CoreAlreadyRunning, StorageTooNew, DamagedFile].some(
    (kind) => error instanceof kind,
  );
  console.error(plain ? `core: ${(error as Error).message}` : error);
  process.exit(1);
}
