import assert from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vitest";
import { clean, Log } from "./log.ts";

const base = mkdtempSync(join(tmpdir(), "ws-log-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

test("keeps no sign-in link, no secret and no page", () => {
  assert.equal(
    clean("open http://127.0.0.1:7431/login?code=abc#/c/12 failed"),
    "open http://127.0.0.1:7431 failed",
  );
  for (const secret of ["/login?code=abc", "token: abc", '{"apiKey":"abc"}'])
    assert.doesNotMatch(clean(secret), /abc/, secret);
  assert.doesNotMatch(clean(`x ${"a1".repeat(20)}`), /a1a1/);
  assert.equal(clean("one\n  two"), "one | two");
  assert.equal(clean("a b ".repeat(1000)).length, 500);
});

test("stays small, readable by its owner alone", () => {
  const path = join(base, "logs/desktop.log");
  const log = new Log(path);
  log.add("Core did not start", new Error("no room"));
  assert.match(readFileSync(path, "utf8"), /Core did not start: no room\n$/);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  for (let at = 0; at < 3000; at++) log.add("a line of words ".repeat(20));
  assert.deepEqual(readdirSync(join(base, "logs")).sort(), [
    "desktop.1.log",
    "desktop.log",
  ]);
  for (const name of readdirSync(join(base, "logs")))
    assert.ok(statSync(join(base, "logs", name)).size < 260 * 1024);
});

test("a folder it cannot write to stops nothing", () => {
  new Log("/proc/none/desktop.log").add("x");
});
