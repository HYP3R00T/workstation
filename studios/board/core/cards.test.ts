import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, test } from "node:test";
import {
  addCard,
  changeCard,
  checkedSpan,
  described,
  listCards,
  listColumns,
  readBoard,
  removeCard,
  setColumn,
  spanOf,
  TABLES,
  upcoming,
} from "./cards.ts";

type Database = Parameters<typeof listCards>[0];
let db: Database;

beforeEach(() => {
  const memory = new DatabaseSync(":memory:");
  for (const table of TABLES) memory.exec(table);
  db = {
    all: (sql, ...values) =>
      memory.prepare(sql).all(...(values as never[])) as never,
    get: (sql, ...values) =>
      memory.prepare(sql).get(...(values as never[])) as never,
    run: (sql, ...values) => {
      const done = memory.prepare(sql).run(...(values as never[]));
      return {
        changes: Number(done.changes),
        id: Number(done.lastInsertRowid),
      };
    },
  };
});

const titles = (column: number) =>
  listCards(db)
    .filter((card) => card.column === column)
    .map(({ title }) => title);

test("a card goes to the end of the first column, or where it is told to", () => {
  addCard(db, { title: "a" });
  addCard(db, { title: "b" });
  addCard(db, { title: "c", index: 0 });
  addCard(db, { title: "d", column: "doing" });
  assert.deepEqual([titles(1), titles(2)], [["c", "a", "b"], ["d"]]);
  assert.throws(() => addCard(db, { title: " " }), /title/);
  assert.throws(
    () => addCard(db, { title: "x", column: "Later" }),
    /no column Later.*To do, Doing, Done/,
  );
});

test("a card moves within its column and to another", () => {
  for (const title of ["a", "b", "c"]) addCard(db, { title });
  changeCard(db, 1, { index: 1 });
  assert.deepEqual(titles(1), ["b", "a", "c"]);
  changeCard(db, 3, { column: 2 });
  changeCard(db, 2, { column: "Doing", index: 0 });
  assert.deepEqual([titles(1), titles(2)], [["a"], ["b", "c"]]);
  assert.equal(removeCard(db, 1).title, "a");
  assert.throws(() => changeCard(db, 1, {}), /no card 1/);
});

test("a date is a day or a time, and is taken away with an empty one", () => {
  const day = { title: "a", start: "2026-12-23", end: "2026-12-25" };
  assert.equal(addCard(db, day).end, "2026-12-25");
  assert.deepEqual(changeCard(db, 1, { title: "b" }).end, "2026-12-25");
  assert.equal(changeCard(db, 1, { start: "2026-12-28" }).end, undefined);
  assert.equal(changeCard(db, 1, { start: "" }).start, undefined);
  for (const [start, end] of [
    ["2026-02-30", ""],
    ["tomorrow", ""],
    ["2026-12-23", "2026-12-22"],
    ["2026-12-23", "2026-12-23T10:00"],
    ["", "2026-12-23"],
  ] as const)
    assert.throws(() => checkedSpan(start, end), Error, `${start} ${end}`);
});

test("days and times typed one by one make one date", () => {
  assert.deepEqual(spanOf("2026-12-23", "", "", ""), {
    start: "2026-12-23",
    end: "",
  });
  assert.deepEqual(spanOf("2026-12-23", "09:00", "", "10:00"), {
    start: "2026-12-23T09:00",
    end: "2026-12-23T10:00",
  });
  assert.equal(spanOf("2026-12-23", "09:00", "", "08:00").end, "");
  assert.equal(spanOf("", "09:00", "2026-12-24", "").start, "");
});

test("columns are added, renamed, moved, and taken away when empty", () => {
  setColumn(db, { title: "Waiting", index: 1 });
  setColumn(db, { id: 1, title: "Ideas" });
  assert.deepEqual(
    listColumns(db).map(({ title }) => title),
    ["Ideas", "Waiting", "Doing", "Done"],
  );
  addCard(db, { title: "a" });
  assert.throws(() => setColumn(db, { id: 1, remove: true }), /Ideas first/);
  setColumn(db, { id: 4, remove: true });
  assert.equal(listColumns(db).length, 3);
});

test("what comes next leaves out what is done or has no date", () => {
  addCard(db, { title: "late", start: "2026-12-30" });
  addCard(db, { title: "soon", start: "2026-12-24T08:00" });
  addCard(db, { title: "none" });
  addCard(db, { title: "over", start: "2026-12-24", column: "Done" });
  assert.deepEqual(
    upcoming(readBoard(db)).map(({ title }) => title),
    ["soon", "late"],
  );
  const span = { from: "2026-12-24", to: "2026-12-24" };
  assert.deepEqual(
    described(readBoard(db), span).map(({ title, done }) => [title, done]),
    [
      ["soon", false],
      ["over", true],
    ],
  );
});
