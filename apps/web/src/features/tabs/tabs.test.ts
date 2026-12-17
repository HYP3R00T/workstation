import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  addTab,
  closeTab,
  keepTabs,
  MOST_TABS,
  moveTab,
  neighbour,
  openSide,
  tabs,
} from "./tabs.ts";

beforeEach(() => {
  for (const id of tabs().open) closeTab(id);
  openSide(undefined);
});

test("a tab opens next to the one shown, once", () => {
  addTab(1);
  addTab(2);
  addTab(3, 1);
  addTab(2);
  assert.deepEqual(tabs().open, [1, 3, 2]);
});

test("closing the shown tab shows its neighbour, and closes the side pane showing it", () => {
  addTab(1);
  addTab(2);
  addTab(3);
  openSide(3);
  assert.equal(closeTab(2), 3);
  assert.equal(closeTab(3), 1);
  assert.equal(tabs().side, undefined);
  assert.equal(closeTab(1), undefined);
});

test("past the limit the oldest tab not shown goes", () => {
  for (let id = 1; id <= MOST_TABS; id++) addTab(id);
  openSide(1);
  addTab(99, 2);
  assert.equal(tabs().open.length, MOST_TABS);
  assert.ok(tabs().open.includes(1));
  assert.ok(tabs().open.includes(2));
  assert.ok(!tabs().open.includes(3));
});

test("tabs move, wrap round, and go with their conversations", () => {
  addTab(1);
  addTab(2);
  addTab(3);
  moveTab(3, 1);
  assert.deepEqual(tabs().open, [3, 1, 2]);
  assert.equal(neighbour(2, 1), 3);
  assert.equal(neighbour(3, -1), 2);
  openSide(2);
  keepTabs((id) => id !== 2);
  assert.deepEqual(tabs().open, [3, 1]);
  assert.equal(tabs().side, undefined);
});
