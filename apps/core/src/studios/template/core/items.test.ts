import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, test } from "node:test";
import { addItem, listItems, setDone, TABLES } from "./items.ts";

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

test("items are added with ids of their own, and marked done", () => {
  addItem(db, " First ");
  addItem(db, "Second");
  setDone(db, 2, true);
  assert.deepEqual(listItems(db), [
    { id: 1, text: "First", done: false },
    { id: 2, text: "Second", done: true },
  ]);
});

test("an empty item and an unknown one are refused", () => {
  assert.throws(() => addItem(db, "  "), /Write something/);
  assert.throws(() => setDone(db, 7, true), /no item 7/);
});
