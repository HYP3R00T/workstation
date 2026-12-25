import assert from "node:assert/strict";
import { test } from "vitest";
import { labelEvery, ticksFor } from "./chart-scale.ts";

test("an axis has round steps that hold every value", () => {
  assert.deepEqual(ticksFor(0, 97), [0, 25, 50, 75, 100]);
  assert.deepEqual(ticksFor(-3, 7), [-5, -2.5, 0, 2.5, 5, 7.5]);
  assert.deepEqual(ticksFor(0, 0.3), [0, 0.1, 0.2, 0.3]);
  for (const [low, high] of [
    [5, 5],
    [0, 0],
    [-2, -2],
  ] as const) {
    const ticks = ticksFor(low, high);
    assert.ok((ticks[0] ?? 1) <= low && (ticks.at(-1) ?? -9) >= high);
    assert.ok(ticks.length > 1);
  }
  assert.equal(labelEvery(["a", "b"], 600), 1);
  assert.ok(labelEvery(Array(60).fill("2026-12-22"), 600) > 5);
});
