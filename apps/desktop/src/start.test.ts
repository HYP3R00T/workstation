// The packed app and a Core that does not run: opening the app starts it, and one the owner stops while the app is open
// stays stopped. A stand-in for the command notes what it is asked. It runs as fence.test.ts does:
//
//   WORKSTATION_DESKTOP_APP=<folder>/workstation-desktop-x64 node --test apps/desktop/src/start.test.ts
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
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { noDesk, openDesk } from "./testing/desk.ts";

const APP = process.env.WORKSTATION_DESKTOP_APP;
const skip = APP === undefined ? "no packed app was given" : (noDesk ?? false);
const base = mkdtempSync(join(tmpdir(), "wsd-"));
const home = join(base, "home");
const running = join(base, "running");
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

before(async () => {
  if (skip !== false) return;
  core = createServer((_req, res) => {
    pages += 1;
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
  const status = (is: boolean) =>
    JSON.stringify({
      ...{ ok: true, protocol, addresses: is ? [url] : [] },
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
status) if [ -e '${running}' ]; then echo '${status(true)}'; else echo '${status(false)}'; fi ;;
start) touch '${running}'; echo '{"ok":true}' ;;
*) echo '{"ok":true,"url":"${url}/login"}' ;;
esac
`,
  );
  chmodSync(join(bin, "workstation"), 0o755);
  ({ desk, env } = await openDesk(base));
});
after(async () => {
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
