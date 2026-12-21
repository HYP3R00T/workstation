// Runs Core. With `--dev`, the web dev server (Vite) serves the web app and proxies to Core, and login links point
// there; without it, Core serves the built web app itself.
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { StorageTooNew } from "./conversation/host.ts";
import { DEFAULT_PORT, startCore } from "./core.ts";
import { CoreAlreadyRunning } from "./storage/lock.ts";

const { values } = parseArgs({
  options: {
    port: { type: "string" },
    dev: { type: "boolean", default: false },
  },
});

const port = Number(
  values.port ?? process.env.WORKSTATION_CORE_PORT ?? DEFAULT_PORT,
);
const webOrigin = values.dev
  ? `http://127.0.0.1:${process.env.WORKSTATION_WEB_PORT ?? 5173}`
  : undefined;

// WORKSTATION_SCRIPTED=1 starts with the scripted stub model (`$ui-showcase`, trigger phrases) instead of the echo model.
const scripted = process.env.WORKSTATION_SCRIPTED === "1";
const tokensPerSecond = Number(process.env.WORKSTATION_STUB_TPS ?? 60);

try {
  const core = await startCore({
    port,
    scripted,
    stubTokensPerSecond: tokensPerSecond,
    // A preview (scripts/preview.ts) runs on a copy of the owner's data: it leaves interrupted turns alone.
    resume: process.env.WORKSTATION_NO_RESUME !== "1",
    ...(webOrigin === undefined
      ? { webDist: fileURLToPath(new URL("../../web/dist", import.meta.url)) }
      : { webOrigin }),
  });
  console.log(
    `core: listening on ${core.url} (pid ${process.pid}, data in ${core.home.core})`,
  );
  console.log(
    `core: open this one-time login link within 5 minutes: ${core.loginLink()}`,
  );
  console.log("core: for another link, run `mise run login`");
  const stop = (signal: string) => {
    console.log(`core: ${signal}, stopping`);
    void core.close().then(() => process.exit(0));
  };
  process.once("SIGINT", () => stop("SIGINT"));
  process.once("SIGTERM", () => stop("SIGTERM"));
} catch (error) {
  if (error instanceof CoreAlreadyRunning || error instanceof StorageTooNew) {
    console.error(`core: ${error.message}`);
    process.exit(1);
  }
  throw error;
}
