// A studio's database: tables brought up to date, changes undone and redone row by row, and screens told only of
// changes.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, test } from "vitest";
import { studioDatabase } from "./database.ts";
import { type Back, Steps } from "./steps.ts";

let folder: string;
let steps: Steps;
let told = 0;
let db: ReturnType<typeof studioDatabase>;
let n = 0;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "ws-db-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

const TABLES = [
  `CREATE TABLE lists(id INTEGER PRIMARY KEY, "the name" TEXT);
   CREATE TABLE cards(id INTEGER PRIMARY KEY, list INTEGER REFERENCES lists(id) ON DELETE CASCADE,
     title TEXT, at REAL, data BLOB, long INTEGER GENERATED ALWAYS AS (length(title)) VIRTUAL)`,
];
beforeEach(() => {
  steps = new Steps();
  told = 0;
  db = studioDatabase(join(folder, `${n++}.sqlite`), steps, () => {
    told += 1;
  });
  db.migrate(TABLES);
  db.run('INSERT INTO lists("the name") VALUES (?)', "It's");
});

const act = async (label: string, work: () => unknown) =>
  (await steps.during({ label, by: "person" }, work)).step;
const cards = () => db.all("SELECT * FROM cards ORDER BY id");

test("each change to the tables runs once, and a broken one leaves nothing", () => {
  db.migrate([...TABLES, "ALTER TABLE cards ADD COLUMN done INTEGER"]);
  db.migrate([...TABLES, "ALTER TABLE cards ADD COLUMN done INTEGER"]);
  assert.throws(() =>
    db.migrate([...TABLES, "", "CREATE TABLE x(a); CREATE TABLE x(a)"]),
  );
  assert.deepEqual(
    db.all("SELECT name FROM sqlite_schema WHERE name = 'x'"),
    [],
  );
});

test("adding, changing and deleting rows is taken back and done again, whatever they hold", async () => {
  await act("add", () => {
    db.run(
      "INSERT INTO cards(list, title, at, data) VALUES (1, ?, ?, ?)",
      'it\'s "a"\ncard',
      0.1 + 0.2,
      new Uint8Array([0, 255]),
    );
    db.run("INSERT INTO cards(list, title) VALUES (1, NULL)");
  });
  const full = cards();
  assert.equal(full.length, 2);
  // A list takes its cards with it, by the database's own rule.
  await act("clear", () => db.run("DELETE FROM lists"));
  assert.deepEqual(cards(), []);
  assert.equal((await steps.undo({}))?.label, "clear");
  assert.deepEqual(cards(), full);
  assert.equal((await steps.undo({}))?.label, "add");
  assert.deepEqual(cards(), []);
  assert.equal(await steps.undo({}), undefined);
  assert.equal((await steps.undo({ redo: true }))?.label, "add");
  assert.deepEqual(cards(), full);
  assert.equal((await steps.undo({ redo: true }))?.label, "clear");
  assert.deepEqual(cards(), []);
  await steps.undo({});
  assert.deepEqual(cards(), full);
});

test("a step takes back its own columns only, also when two run at once", async () => {
  await act("add", () =>
    db.run("INSERT INTO cards(list, title) VALUES (1,'a')"),
  );
  let go = () => {};
  const wait = new Promise<void>((resolve) => {
    go = resolve;
  });
  const slow = act("rename", async () => {
    db.run("UPDATE cards SET title = 'b'");
    await wait;
    db.run("INSERT INTO cards(title) VALUES ('from rename')");
  });
  await act("move", () => db.run("UPDATE cards SET at = 5"));
  go();
  const step = await slow;
  await steps.undo({ id: step?.id ?? 0 });
  assert.deepEqual(
    cards().map(({ title, at }) => [title, at]),
    [["a", 5]],
  );
});

test("a transaction is all or nothing, and what a failed action changed can be taken back", async () => {
  assert.throws(() =>
    db.transaction(() => {
      db.run("DELETE FROM lists");
      throw new Error("no");
    }),
  );
  assert.equal(db.all("SELECT * FROM lists").length, 1);
  await assert.rejects(
    act("half", () => {
      db.run("DELETE FROM lists");
      throw new Error("no");
    }),
  );
  assert.equal(db.all("SELECT * FROM lists").length, 0);
  await steps.undo({});
  assert.equal(db.all("SELECT * FROM lists").length, 1);
});

test("the screens are told of changes and not of reads", async () => {
  const before = told;
  db.all("WITH x AS (SELECT 1) SELECT * FROM x");
  db.get("SELECT * FROM lists");
  await act("nothing", () => db.run("DELETE FROM cards"));
  assert.equal(told, before);
  db.get("INSERT INTO cards(title) VALUES ('x') RETURNING id");
  assert.equal(told, before + 1);
  db.transaction(() => {
    db.run("INSERT INTO cards(title) VALUES ('y')");
    db.run("INSERT INTO cards(title) VALUES ('z')");
  });
  assert.equal(told, before + 2);
  // The studio's own work is not a step.
  assert.equal(await steps.undo({}), undefined);
});

test("a change made elsewhere is taken back and said so, and done again when it can be", async () => {
  const steps = new Steps();
  let door = "open";
  await steps.during({ label: "close", by: "person" }, () => {
    door = "closed";
    steps.now?.back.push(() => {
      door = "open";
    });
  });
  const done = await steps.undo({});
  assert.deepEqual([door, done], ["open", { label: "close" }]);
  assert.equal(await steps.undo({}), undefined);
  assert.equal(await steps.undo({ redo: true }), undefined);

  const move = (to: string): Back => {
    const from = door;
    door = to;
    return () => move(from);
  };
  await steps.during({ label: "lock", by: "agent" }, () => {
    steps.now?.back.push(move("locked"));
  });
  for (let round = 0; round < 2; round++) {
    assert.equal((await steps.undo({}))?.label, "lock");
    assert.equal(door, "open");
    assert.equal((await steps.undo({ redo: true }))?.label, "lock");
    assert.equal(door, "locked");
  }
});
