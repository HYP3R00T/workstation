import assert from "node:assert/strict";
import { test } from "node:test";
import {
  around,
  boxOf,
  type CanvasItem,
  changed,
  moved,
  opposite,
  pathOf,
  touches,
} from "./canvas-items.ts";

const note = (id: string, x: number): CanvasItem => ({
  id,
  kind: "note",
  x,
  y: 0,
  w: 10,
  h: 10,
  text: id,
});

test("things are measured and moved, arrows and drawings too", () => {
  const arrow = { id: "a", kind: "arrow", x: 10, y: 10, w: -5, h: 5 } as const;
  assert.deepEqual(boxOf(arrow), { x: 5, y: 10, w: 5, h: 5 });
  const line: CanvasItem = { id: "l", kind: "stroke", points: [0, 5, 4, 1] };
  assert.deepEqual(boxOf(line), { x: 0, y: 1, w: 4, h: 4 });
  assert.deepEqual(moved(line, 1, 2), { ...line, points: [1, 7, 5, 3] });
  assert.deepEqual(around([arrow, line]), { x: 0, y: 1, w: 10, h: 14 });
  assert.equal(around([]), undefined);
  assert.ok(touches(boxOf(arrow), { x: 0, y: 0, w: 5, h: 10 }));
  assert.ok(!touches(boxOf(arrow), { x: 0, y: 0, w: 4, h: 10 }));
  assert.match(pathOf([1, 1]), /^M1,1/);
  assert.match(pathOf([0, 0, 2, 2, 4, 0]), /^M0,0Q2,2 3,1L4,0$/);
});

test("a change is taken back without touching what others changed since", () => {
  const before = [note("a", 0), note("b", 20)];
  const change = { put: [note("a", 5), note("c", 40)], remove: ["b"] };
  const after = changed(before, change);
  assert.deepEqual(
    after.map(({ id }) => id),
    ["a", "c"],
  );
  const back = opposite(before, change);
  const later = [...after, note("agent", 99)];
  assert.deepEqual(
    changed(later, back).map(({ id }) => id),
    ["a", "agent", "b"],
  );
  assert.deepEqual(changed(later, back)[0], before[0]);
});
