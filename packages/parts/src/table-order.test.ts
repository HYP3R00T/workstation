import assert from "node:assert/strict";
import { test } from "node:test";
import { inOrder, turned, typed } from "./table-order.ts";

test("rows are sorted by what a column holds, empty cells last both ways", () => {
  const rows = [{ n: 10 }, { n: null }, { n: 9 }, { n: 100 }];
  const by = (down: boolean) =>
    inOrder(rows, { column: "n", down }, (row) => row.n).map(({ n }) => n);
  assert.deepEqual(by(false), [9, 10, 100, null]);
  assert.deepEqual(by(true), [100, 10, 9, null]);
  assert.equal(
    inOrder(rows, undefined, () => 0),
    rows,
  );
  const names = ["file10", "file2"];
  assert.deepEqual(
    inOrder(names, { column: "", down: false }, (name) => name),
    ["file2", "file10"],
  );
});

test("a heading sorts up, then down, then not", () => {
  const up = turned(undefined, "a");
  const down = turned(up, "a");
  assert.deepEqual(
    [up?.down, down?.down, turned(down, "a"), turned(down, "b")?.down],
    [false, true, undefined, false],
  );
});

test("what is typed becomes what the column holds, or is refused", () => {
  assert.equal(typed("1,200.5", "number"), 1200.5);
  assert.equal(typed("12 apples", "number"), undefined);
  assert.equal(typed("", "number"), null);
  assert.equal(typed("2026-12-23", "date"), "2026-12-23");
  assert.equal(typed("soon", "date"), undefined);
  assert.equal(typed("", "text"), "");
});
