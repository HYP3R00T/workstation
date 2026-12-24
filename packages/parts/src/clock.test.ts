import assert from "node:assert/strict";
import { test } from "node:test";
import { clock, rulerStep, snapped } from "./clock.ts";

test("times are written as players write them", () => {
  assert.equal(clock(75.32, 1), "1:15.3");
  assert.equal(clock(59.96, 1), "1:00.0");
  assert.equal(clock(3725), "1:02:05");
  assert.equal(clock(-1), "0:00");
});

test("a ruler's marks have room, and a clip snaps to what is near", () => {
  assert.equal(rulerStep(100), 1);
  assert.equal(rulerStep(1), 120);
  assert.equal(snapped(4.9, [0, 5, 5.2], 0.2), 5);
  assert.equal(snapped(4.5, [0, 5], 0.2), 4.5);
});
