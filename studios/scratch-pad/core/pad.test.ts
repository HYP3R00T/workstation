import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, test } from "node:test";
import {
  changePad,
  checked,
  described,
  laidOut,
  listItems,
  TABLES,
} from "./pad.ts";

type Database = Parameters<typeof listItems>[0];
let db: Database;

beforeEach(() => {
  const memory = new DatabaseSync(":memory:");
  for (const table of TABLES) memory.exec(table);
  db = {
    all: (sql, ...values) =>
      memory.prepare(sql).all(...(values as never[])) as never,
    get: (sql, ...values) =>
      memory.prepare(sql).get(...(values as never[])) as never,
    run: (sql, ...values) =>
      memory.prepare(sql).run(...(values as never[])) as never,
  };
});

const box = { id: "a", kind: "box", x: 0, y: 0, w: 50, h: 40 } as const;
const line = { id: "b", kind: "stroke", points: [10, 80, 30, 60] } as const;

test("a changed thing keeps its place between the others, and a removed one is gone", () => {
  changePad(db, { put: [box, line], remove: [] });
  changePad(db, { put: [{ ...box, x: 5, more: "left out" }], remove: [] });
  assert.deepEqual(listItems(db), [{ ...box, x: 5 }, line]);
  changePad(db, { put: [], remove: ["a", "never there"] });
  assert.deepEqual(listItems(db), [line]);
});

test("what is no thing for the pad is refused", () => {
  for (const wrong of [
    undefined,
    { ...box, id: "" },
    { ...box, kind: "photo" },
    { ...box, w: "wide" },
    { ...line, points: [1, 2, 3] },
  ])
    assert.throws(() => checked(wrong));
});

test("new notes go below everything, four in a row", () => {
  let next = 0;
  const notes = laidOut(
    [box, { ...line, points: [...line.points] }],
    ["1", " ", "2", "3", "4", "5"],
    3,
    () => `n${next++}`,
  );
  assert.deepEqual(
    notes.map((note) => note.kind === "note" && [note.x, note.y, note.text]),
    [
      [0, 104, "1"],
      [204, 104, "2"],
      [408, 104, "3"],
      [612, 104, "4"],
      [0, 248, "5"],
    ],
  );
});

test("an agent reads where a drawing is and not its points", () => {
  assert.deepEqual(described([{ ...line, points: [...line.points] }]), [
    { id: "b", kind: "stroke", x: 10, y: 60, w: 20, h: 20 },
  ]);
});
