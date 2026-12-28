// The packed app opens at all, on a computer where nothing is installed: its first screen loads and asks for its words.
// A release is not published before this passes on the very files it has.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, inject, test } from "vitest";
import { openDesk } from "./testing/desk.ts";

const APP = inject("app");
const base = mkdtempSync(join(tmpdir(), "wsd-"));
let desk: ChildProcess | undefined;
let app: ChildProcess | undefined;

afterAll(async () => {
  for (const one of [app, desk]) {
    one?.kill();
    while (one?.exitCode === null && one.signalCode === null) await delay(50);
  }
  rmSync(base, { recursive: true, force: true });
});

test("the first screen loads", { skip: APP === undefined }, async () => {
  const folder = APP ?? "";
  const opened = await openDesk(base);
  desk = opened.desk;
  const home = join(base, "home");
  app = spawn(join(folder, "workstation-desktop"), ["--open"], {
    env: { ...opened.env, WORKSTATION_HOME: home },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const path = join(home, "logs/desktop.log");
  const log = () => (existsSync(path) ? readFileSync(path, "utf8") : "");
  const screen = existsSync(join(folder, "core.json"))
    ? "Install Workstation"
    : "Workstation is not installed";
  const line = `the first screen is there: ${screen}\n`;
  for (let waited = 0; !log().includes(line); waited += 100) {
    assert.equal(app.exitCode ?? app.signalCode, null, `it ended: ${log()}`);
    assert.ok(waited < 40_000, `it did not come: ${log()}`);
    await delay(100);
  }
});
