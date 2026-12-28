// Work that nobody waits for may fail; Core and all it runs go on.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "vitest";
import { type CoreProcess, coreProcess } from "./testing/core-process.ts";
import { until } from "./testing/helpers.ts";
import { freePort } from "./testing/ports.ts";

let home: string;
let core: CoreProcess | undefined;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "ws-background-"));
});
afterEach(async () => {
  await core?.stop();
  core = undefined;
  rmSync(home, { recursive: true, force: true });
});

const answers = async (url: string) =>
  (await fetch(url).catch(() => undefined))?.status !== undefined;

test("a page whose port another program has does not end Core, and the command says why", async () => {
  const port = await freePort();
  mkdirSync(join(home, "core"), { recursive: true });
  writeFileSync(join(home, "core", "web-off"), "");
  core = coreProcess(home, ["--page"], { WORKSTATION_WEB_PORT: String(port) });
  const url = await core.url();
  const web = (to: string) =>
    new Promise<{ code: number | null; said: string }>((done) => {
      const command = spawn(
        process.execPath,
        [join(import.meta.dirname, "cli/workstation.ts"), "web", to],
        {
          env: {
            ...process.env,
            WORKSTATION_HOME: home,
            WORKSTATION_WEB_PORT: String(port),
          },
        },
      );
      let said = "";
      for (const stream of [command.stdout, command.stderr])
        stream.on("data", (chunk) => {
          said += chunk;
        });
      command.once("close", (code) => done({ code, said }));
    });

  const other = createServer((_, res) => res.end("other"));
  await new Promise<void>((done) => {
    other.listen(port, "127.0.0.1", done);
  });
  const refused = await web("on");
  assert.equal(refused.code, 1, refused.said);
  assert.match(refused.said, new RegExp(`Another program has port ${port}`));
  assert.equal(await answers(url), true);

  await new Promise((done) => {
    other.close(done);
    other.closeAllConnections();
  });
  const opened = await web("on");
  assert.equal(opened.code, 0, opened.said);
  assert.equal(await answers(`http://127.0.0.1:${port}`), true);
  assert.equal((await web("off")).code, 0);
  await until(
    async () => !(await answers(`http://127.0.0.1:${port}`)) || undefined,
    5_000,
    "the page to close",
  );
  assert.equal(await answers(url), true);
});

test("a failure that nobody listens to is logged, and Core goes on", async () => {
  // Once Core runs: it listens for SIGUSR2 last.
  const fail =
    'setInterval(() => { if (globalThis.failed !== true && process.listenerCount("SIGUSR2") > 0) { globalThis.failed = true; Promise.reject(new Error("nobody listens")); } }, 20).unref()';
  core = coreProcess(home, [], {
    NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(fail)}`,
  });
  const url = await core.url();
  const log = join(home, "logs", "core.log");
  const line = await until(
    async () =>
      (await readFile(log, "utf8"))
        .split("\n")
        .find((text) => text.includes("nobody listens")),
    5_000,
    "the failure in the log",
  );
  assert.match(line, /background work failed/);
  assert.equal(await answers(url), true);
  // It still ends as it should.
  core.child.kill("SIGINT");
  assert.equal(await core.ended, 0);
});
