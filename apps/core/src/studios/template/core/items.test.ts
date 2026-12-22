import assert from "node:assert/strict";
import { test } from "node:test";
import { addItem, setDone } from "./items.ts";

test("items are added with ids of their own, and marked done", () => {
  const items = addItem(addItem([], " First "), "Second");
  assert.deepEqual(items, [
    { id: 1, text: "First", done: false },
    { id: 2, text: "Second", done: false },
  ]);
  assert.equal(setDone(items, 2, true)[1]?.done, true);
});

test("an empty item and an unknown one are refused", () => {
  assert.throws(() => addItem([], "  "), /Write something/);
  assert.throws(() => setDone([], 7, true), /no item 7/);
});
