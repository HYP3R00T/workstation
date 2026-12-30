import assert from "node:assert/strict";
import { test } from "vitest";
import { middleOf } from "./middle.ts";

test("the middle stays in the middle of the window, whichever side is wider", () => {
  for (const [left, right] of [
    [200, 300],
    [300, 200],
    [20, 20],
  ] as const) {
    const room = middleOf(1200, left, right);
    assert.equal(room.left + room.width / 2, 600);
    assert.ok(room.left > left && room.left + room.width < 1200 - right);
  }
});

test("with hardly any room it takes what is between the sides, and never lies over one", () => {
  const room = middleOf(700, 350, 200);
  assert.ok(room.left > 350);
  assert.ok(room.width > 0 && room.left + room.width < 500);
  assert.equal(middleOf(400, 300, 200).width, 0);
});
