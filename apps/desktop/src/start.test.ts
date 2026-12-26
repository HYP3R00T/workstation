// The packed app and a Core that does not run: opening the app starts it, and one the owner stops while the app is open
// stays stopped. A stand-in for the command notes what it is asked. It runs as fence.test.ts does.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, inject, test } from "vitest";
import { openDesk } from "./testing/desk.ts";

const APP = inject("app");
const skip = APP === undefined;
const base = mkdtempSync(join(tmpdir(), "wsd-"));
const home = join(base, "home");
const running = join(base, "running");
const updating = join(base, "updating");
const calls = join(base, "calls");
const program = join(APP ?? "", "workstation-desktop");
let desk: ChildProcess | undefined;
let app: ChildProcess | undefined;
let env: NodeJS.ProcessEnv = {};
let core: Server;
let pages = 0;

const asked = (what: string) =>
  (existsSync(calls) ? readFileSync(calls, "utf8") : "")
    .split("\n")
    .filter((line) => line === what).length;
const until = async (what: string, is: () => boolean) => {
  for (let waited = 0; !is(); waited += 100) {
    assert.ok(waited < 40_000, `${what} did not come`);
    await delay(100);
  }
};
const open = () =>
  spawn(program, ["--open"], {
    env: { ...env, WORKSTATION_HOME: home },
    stdio: "ignore",
  });

beforeAll(async () => {
  if (skip) return;
  core = createServer((req, res) => {
    // The window's own; the app also asks now and then whether Core is there.
    if (req.headers["user-agent"] !== undefined) pages += 1;
    res.setHeader("content-type", "text/html");
    // As Core's page does, it asks for something now and then.
    res.end(
      `<!doctype html><title>x</title><script>setInterval(() => fetch("/api/x"), 1000)</script>`,
    );
  });
  await new Promise<void>((done) => core.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${(core.address() as AddressInfo).port}`;
  const { protocol } = JSON.parse(
    readFileSync(join(APP ?? "", "part.json"), "utf8"),
  );
  const status = (is: boolean, updates = false) =>
    JSON.stringify({
      ...{ ok: true, protocol, ...(updates && { updating: true }) },
      core: { installed: "x", running: is, ...(is && { url }) },
      ...{ web: { on: false }, desktop: {} },
    });
  const bin = join(home, "app/current/bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "workstation"),
    `#!/bin/sh
echo "$1" >> '${calls}'
case "$1" in
status) if [ -e '${running}' ]; then echo '${status(true)}'; elif [ -e '${updating}' ]; then echo '${status(false, true)}'; else echo '${status(false)}'; fi ;;
start) touch '${running}'; echo '{"ok":true}' ;;
*) echo '{"ok":true,"url":"${url}/login"}' ;;
esac
`,
  );
  chmodSync(join(bin, "workstation"), 0o755);
  ({ desk, env } = await openDesk(base));
});
afterAll(async () => {
  app?.kill("SIGKILL");
  desk?.kill();
  core?.close();
  await delay(300);
  rmSync(base, { recursive: true, force: true, maxRetries: 3 });
});

test("opening the app starts Core, and a Core that is stopped stays so until it is opened again", {
  skip,
}, async () => {
  app = open();
  await until("the page", () => pages > 0);
  assert.equal(asked("start"), 1);
  // Its page has to be there for a while, or the app takes it for one that never comes.
  await delay(6000);
  const looks = asked("status");
  rmSync(running);
  const { port } = core.address() as AddressInfo;
  core.close();
  core.closeAllConnections();
  await until("another look", () => asked("status") > looks);
  await delay(3000);
  assert.equal(asked("start"), 1);
  core.listen(port, "127.0.0.1");
  pages = 0;
  open();
  await until("the page again", () => pages > 0);
  assert.equal(asked("start"), 2);
});

test("a Core that an update stopped is waited for, and not started, also when the app is opened then", {
  skip,
}, async () => {
  await delay(6000);
  const { port } = core.address() as AddressInfo;
  const looks = asked("status");
  writeFileSync(updating, "");
  rmSync(running);
  core.close();
  core.closeAllConnections();
  // It keeps looking.
  await until("the waiting", () => asked("status") > looks + 3);
  open();
  await delay(3000);
  assert.equal(asked("start"), 2);
  pages = 0;
  core.listen(port, "127.0.0.1");
  writeFileSync(running, "");
  rmSync(updating);
  await until("the page after the update", () => pages > 0);
  assert.equal(asked("start"), 2);
});
