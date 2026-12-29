import assert from "node:assert/strict";
import { fenceHelp } from "@workstation/protocol/fence-help";
import { test } from "vitest";
import type { Status } from "../core/command.ts";
import {
  during,
  failed,
  isBetween,
  missing,
  screenOf,
  stopped,
  unfenced,
  updating,
} from "./screens.ts";

const status = (core: Status["core"], protocol = 1): Status => ({
  ...{ protocol, core, web: { on: true }, desktop: {} },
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

test("an update that has Core stopped is not a stop, and has nothing to press", () => {
  const away = status({ installed: "1", running: false });
  assert.equal(isBetween({ ...away, updating: true }), true);
  // An older command does not say it.
  assert.equal(isBetween(away), false);
  assert.equal(screenOf(away, 1, 5), stopped);
  const runs = status({ installed: "1", running: true });
  assert.equal(isBetween({ ...runs, updating: true }), false);
  assert.equal(updating.button, undefined);
});

test("without the fence there is nothing to install", () => {
  const { button, commands } = unfenced(fenceHelp("x", "apparmor"));
  assert.equal(button?.deed, "look");
  assert.ok((commands?.length ?? 0) > 0);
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
