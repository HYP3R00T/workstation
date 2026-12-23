import assert from "node:assert/strict";
import { test } from "node:test";
import type { Status } from "./command.ts";
import { during, failed, missing, screenOf, stopped } from "./screens.ts";

const status = (core: Status["core"], protocol = 1): Status => ({
  ...{ protocol, core, web: { on: true }, desktop: {}, addresses: [] },
});

test("opens the page only when Core runs and speaks the same", () => {
  const running = { installed: "1", running: true };
  assert.equal(screenOf(status(running), 1, 5), undefined);
  assert.match(screenOf(status(running, 2), 1, 5)?.title ?? "", /app is older/);
  assert.match(screenOf(status(running, 1), 2, 5)?.title ?? "", /older than/);
});

test("offers the one thing that helps", () => {
  const at = (core: Status["core"], size?: number) =>
    screenOf(status(core), 1, size)?.button?.deed;
  assert.equal(at({ installed: "1", running: false }), "start");
  assert.equal(at({ running: false }, 5), "install");
  // Without a package to install there is nothing to press but to look again.
  assert.equal(at({ running: false }), "look");
});

test("a problem goes when the next try begins, and ends the progress", () => {
  const wrong = failed(during(missing(5), { step: "unpack" }), new Error("No"));
  assert.equal(wrong.problem, "No");
  assert.equal(wrong.busy, undefined);
  const again = during(wrong, { step: "download", done: 1, total: 4 });
  assert.equal(again.problem, undefined);
  assert.deepEqual(again.busy, { text: "Downloading", part: 0.25 });
  assert.equal(stopped.problem, undefined);
});
