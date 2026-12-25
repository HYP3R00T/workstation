import assert from "node:assert/strict";
import { test } from "vitest";
import { onScrollbar } from "./scrollbars.ts";

// 100 by 100 with a border of 1, and a scroll bar of 8 on the right.
const box = {
  left: 10,
  top: 20,
  right: 109,
  bottom: 119,
  clientLeft: 1,
  clientTop: 1,
  clientWidth: 90,
  clientHeight: 98,
};

test("a scroll bar's line is all of its length, and nothing beside it", () => {
  assert.equal(onScrollbar(box, 101, 21), true);
  assert.equal(onScrollbar(box, 108, 118), true);
  assert.equal(onScrollbar(box, 100, 60), false);
  assert.equal(onScrollbar(box, 109, 60), false);
  assert.equal(onScrollbar(box, 105, 20), false);
});

test("a box without a scroll bar has no line, only a border", () => {
  const plain = { ...box, clientWidth: 98 };
  assert.equal(onScrollbar(plain, 108, 60), false);
  assert.equal(onScrollbar(plain, 109, 60), false);
});
