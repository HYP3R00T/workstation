import assert from "node:assert/strict";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, test } from "vitest";
import { scriptedCore } from "../../testing/scripted-core.ts";
import { removeHome, home as userHome } from "../../testing/throwaway-home.ts";
import { RunRecord } from "./run-record.ts";

afterAll(removeHome);

const ran = (who: string, text: string, conversationId = 1) =>
  ({ kind: "ran", who, text, tool: "bash", conversationId }) as const;

test("lines are found by any word, newest first, and in pages", () => {
  const record = new RunRecord();
  for (let n = 1; n <= 5; n++) record.add(ran("Garden", `git push ${n}`));
  record.add(ran("Kitchen", "ls -la", 2));
  const { entries, more } = record.find({ query: "garden pus", count: 2 });
  assert.deepEqual(
    entries.map((entry) => entry.text),
    ["git push 5", "git push 4"],
  );
  assert.equal(more, true);
  const rest = record.find({ query: "push", before: entries[1]?.id });
  assert.equal(rest.entries.length, 3);
  assert.equal(rest.more, false);
  assert.equal(record.find({ in: (id) => id === 2 }).entries.length, 1);
  record.close();
});

test("a record from before reasons were kept opens, and finds what went wrong with what worked next", async () => {
  const file = join(userHome, "older.sqlite");
  const older = new DatabaseSync(file);
  older.exec(`CREATE TABLE record (
    id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, kind TEXT NOT NULL, who TEXT NOT NULL, asked TEXT,
    conversation INTEGER, tool TEXT, text TEXT NOT NULL, outcome TEXT, times INTEGER NOT NULL DEFAULT 1,
    call TEXT, subject TEXT
  )`);
  older.exec(
    "INSERT INTO record (at, kind, who, conversation, tool, text, outcome) VALUES (1, 'ran', 'Old', 1, 'bash', 'old one', 'failed')",
  );
  older.close();
  const record = new RunRecord(file);
  record.add({ ...ran("A", "one"), outcome: "failed", why: "No such file" });
  record.add({ ...ran("A", "elsewhere", 2), outcome: "done" });
  record.add({ ...ran("A", "two"), outcome: "done" });
  record.add({ ...ran("A", "three"), outcome: "done", heldBy: "the fence" });
  const failed = record.find({ trouble: "failed" }).entries;
  assert.deepEqual(
    failed.map(({ text }) => text),
    ["three", "one", "old one"],
  );
  assert.equal(failed[1]?.why, "No such file");
  assert.equal(failed[2]?.why, undefined);
  assert.ok(failed[1]);
  assert.equal(record.workedAfter(failed[1])?.text, "two");
  assert.deepEqual(
    record.find({ trouble: "refused" }).entries.map(({ text }) => text),
    ["three"],
  );
  record.close();
});

test("a run names the yes to its own call, else the one that stood then", () => {
  const record = new RunRecord();
  const by = { who: "You", subject: "own/deploy" };
  record.add({ ...ran("A", "before"), subject: "own/deploy" });
  record.add({ kind: "yes", text: "first", ...by });
  record.add({ ...ran("A", "one"), subject: "own/deploy" });
  record.add({ kind: "yes", text: "second", ...by });
  record.add({ ...ran("A", "two"), subject: "own/deploy" });
  record.add({
    kind: "yes",
    who: "You",
    text: "this call",
    call: "c1",
    conversationId: 1,
  });
  record.add({ ...ran("A", "three"), subject: "own/deploy", call: "c1" });
  // The same call id in another conversation is another call.
  record.add({ ...ran("B", "four", 2), call: "c1" });
  const yes = (text: string) =>
    record.find({ query: text }).entries.find((entry) => entry.text === text)
      ?.yes;
  assert.deepEqual(yes("before"), {});
  assert.equal(yes("one")?.text, "first");
  assert.equal(yes("two")?.text, "second");
  assert.equal(yes("three")?.text, "this call");
  assert.equal(yes("four"), undefined);
  record.close();
});

test("an agent that floods it pushes out only its own lines", () => {
  const record = new RunRecord(undefined, undefined, 100);
  record.add({ kind: "yes", who: "You", text: "agreed" });
  record.add(ran("Quiet", "rm -rf garden", 2));
  for (let n = 0; n < 1000; n++) record.add(ran("Loud", `true ${n}`));
  const { entries } = record.find({ count: 500 });
  assert.ok(entries.length <= 100);
  assert.ok(entries.some((entry) => entry.text === "agreed"));
  assert.ok(entries.some((entry) => entry.text === "rm -rf garden"));
  record.close();
});

test("what runs by the clock is one line a day, until something about it changes", () => {
  const record = new RunRecord();
  const line = {
    kind: "ran",
    who: "Widget sun",
    text: "sun.sh",
    subject: "widget:sun",
  } as const;
  record.again({ ...line, outcome: "done" });
  record.again({ ...line, outcome: "done" });
  record.again({ ...line, outcome: "failed" });
  record.add({ kind: "yes", who: "You", text: "ok", subject: line.subject });
  record.again({ ...line, outcome: "failed" });
  assert.deepEqual(
    record.find({}).entries.map((entry) => [entry.kind, entry.times]),
    [
      ["ran", undefined],
      ["yes", undefined],
      ["ran", undefined],
      ["ran", 2],
    ],
  );
  record.close();
});

test("a file that cannot be read is put aside, not lost", async () => {
  const folder = join(userHome, "broken-record");
  await mkdir(folder);
  const file = join(folder, "record.sqlite");
  await writeFile(file, "not a database, but long enough to look like one");
  const record = RunRecord.open(file);
  record.add(ran("A", "works"));
  assert.equal(record.find({}).entries.length, 1);
  record.close();
  assert.ok(
    (await readdir(folder)).some((name) => name.includes("unreadable")),
  );
});

test("Core writes down calls, refusals, the owner's changes and yeses, and agents cannot reach it", async () => {
  const s = await scriptedCore({ userHome, adminMode: "full" });
  try {
    const read = async (q = "") =>
      (
        await s.request<ReturnType<RunRecord["find"]>>(
          "GET",
          `/api/record?q=${encodeURIComponent(q)}`,
        )
      ).body.entries;
    const garden = join(userHome, "garden");
    await mkdir(garden);
    const project = await s.request<{ id: string }>("POST", "/api/projects", {
      name: "Garden",
      folders: [garden],
    });
    const { conversations } = (
      await s.request<{ conversations: { id: number }[] }>(
        "GET",
        "/api/workspace",
      )
    ).body;
    const athena = conversations[0]?.id ?? 0;

    await s.tool(athena, "bash", { command: "echo planted-rose" });
    const [line] = await read("planted-rose");
    assert.equal(line?.tool, "bash");
    assert.equal(line?.outcome, "done");
    assert.equal(line?.asked, "You");
    assert.equal(line?.conversationId, athena);

    // The settings that hold agents back.
    const [admin] = await read("adminMode");
    assert.equal(admin?.who, "You");
    await s.request("PATCH", `/api/projects/${project.body.id}`, {
      network: [],
    });
    assert.equal((await read("network Garden"))[0]?.kind, "yes");

    // Attacks on the file itself, through a command and through the file tools.
    const file = s.core.home.record;
    const before = (await read()).length;
    // Inside the fence there is an empty folder in its place: what a command does there reaches nothing.
    for (const command of [
      `cat ${file}`,
      `echo x > ${file}`,
      `rm -f ${file} ${file}-wal`,
      `mv ${s.core.home.core} ${s.core.home.core}-gone`,
    ])
      assert.doesNotMatch(
        (await s.tool(athena, "bash", { command })).text,
        /SQLite/,
      );
    const kept = new DatabaseSync(file, { readOnly: true });
    assert.deepEqual(
      { ...kept.prepare("PRAGMA integrity_check").get() },
      {
        integrity_check: "ok",
      },
    );
    kept.close();
    for (const [name, args] of [
      ["read", { path: file }],
      ["write", { path: file, content: "x" }],
    ] as const)
      assert.equal((await s.tool(athena, name, args)).isError, true);
    // Every attempt is a line of its own.
    const now = await read();
    assert.equal(now.length, before + 6);
    assert.ok(now.some((entry) => entry.text.includes(`rm -f ${file}`)));
    // No request changes it either.
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const)
      assert.ok((await s.request(method, "/api/record")).status >= 400);
  } finally {
    await s.close();
  }
});
