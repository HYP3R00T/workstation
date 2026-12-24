import assert from "node:assert/strict";
import { test } from "node:test";
import { START_LAYOUTS } from "@workstation/protocol";
import { layoutOf, movedTo, resized, sized } from "./layout.ts";

const layout = ["a", "b", "c"].map((widget) => ({
  widget,
  size: sized(4, 3),
}));
const ids = (items: readonly { widget: string }[]) =>
  items.map((item) => item.widget).join("");

test("a widget takes the place of the one it is moved to, forwards and back", () => {
  assert.equal(ids(movedTo(layout, "a", "c")), "bca");
  assert.equal(ids(movedTo(layout, "c", "a")), "cab");
  assert.equal(movedTo(layout, "a", "gone"), layout);
  assert.equal(movedTo(layout, "a", "a"), layout);
});

test("a size stays within the grid", () => {
  assert.deepEqual(sized(0.4, -2), [3, 1]);
  assert.deepEqual(sized(40, 3.6), [12, 4]);
  assert.deepEqual(resized(layout, "b", [6, 2])[1]?.size, [6, 2]);
  assert.deepEqual(resized(layout, "b", [6, 2])[0]?.size, [4, 3]);
});

test("a surface nobody arranged is as it starts, and one arranged empty stays empty", () => {
  assert.equal(layoutOf({ own: [], surfaces: {} }, "home"), START_LAYOUTS.home);
  assert.deepEqual(layoutOf({ own: [], surfaces: { home: [] } }, "home"), []);
  assert.deepEqual(layoutOf({ own: [], surfaces: {} }, "project:x"), []);
});
