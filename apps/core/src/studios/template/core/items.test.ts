import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addItem, listItems, setDone, TABLES } from "./items.ts";
import { testDatabase } from "./testing.ts";

let db: ReturnType<typeof testDatabase>;

beforeEach(() => {
  db = testDatabase();
  for (const change of TABLES) db.memory.exec(change);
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

test("words that look like SQL are only words", () => {
  addItem(db, "'); DROP TABLE items; --");
  assert.equal(listItems(db)[0]?.text, "'); DROP TABLE items; --");
});

test("what the first version kept is still there after every later change to the tables", () => {
  const old = testDatabase();
  const [first = "", ...later] = TABLES;
  old.memory.exec(first);
  old.memory.exec("INSERT INTO items(text) VALUES ('Old')");
  for (const change of later) old.memory.exec(change);
  assert.deepEqual(
    listItems(old).map(({ text }) => text),
    ["Old"],
  );
});
