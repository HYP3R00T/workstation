// Undoing what agents changed, through whole conversations.
import assert from "node:assert/strict";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ChangedFiles, TurnChanges } from "@workstation/protocol";
import { afterAll, beforeAll, describe, test } from "vitest";
import { until } from "../../testing/helpers.ts";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../testing/scripted-core.ts";
import {
  type ChangeRecord,
  mergeChanges,
  settleShared,
} from "./change-records.ts";

const v = (blob: string) => ({ blob, mode: "100644" });
const record = (
  at: number,
  file: ChangeRecord["files"][number],
  more: Partial<ChangeRecord> = {},
): ChangeRecord => ({
  at,
  end: at + 1,
  conversations: [1],
  tool: "bash",
  root: "/p",
  files: [file],
  ...more,
});

describe("putting a turn's calls together", () => {
  test("a file is as before the first call and after the last", () => {
    const [file, ...rest] = mergeChanges([
      record(1, { path: "a", before: v("1"), after: v("2") }),
      record(3, { path: "a", before: v("2"), after: v("3") }),
      record(5, { path: "b", after: v("9") }),
      record(7, { path: "b", before: v("9") }),
    ]);
    assert.deepEqual([file?.before, file?.after], [v("1"), v("3")]);
    assert.equal(file?.between, false);
    assert.equal(rest.length, 0, "made and removed again is no change");
  });
  test("someone else's change between two calls is noticed", () => {
    const [file] = mergeChanges([
      record(1, { path: "a", before: v("1"), after: v("2") }),
      record(3, { path: "a", before: v("theirs"), after: v("3") }),
    ]);
    assert.equal(file?.between, true);
  });
  test("a change two conversations saw belongs to the one that named the file, or to either", () => {
    const names = (tool: string) => tool === "edit";
    const change = () => ({ path: "a", before: v("1"), after: v("2") });
    const command = record(1, change(), { end: 10 });
    const edit = record(3, change(), { conversations: [2], tool: "edit" });
    settleShared(command, [edit], names);
    assert.equal(command.files.length, 0);
    const one = record(1, change(), { end: 10 });
    const two = record(3, change(), { conversations: [2] });
    settleShared(one, [two], names);
    assert.equal(one.files[0]?.shared && two.files[0]?.shared, true);
  });
});

describe("undoing a turn", () => {
  let s: ScriptedCore;
  beforeAll(async () => {
    s = await scriptedCore();
  });
  afterAll(() => s.close());

  const chat = async () => {
    const { id, folder = "" } = (
      await s.request<{ id: number; folder?: string }>(
        "POST",
        "/api/conversations",
        {},
      )
    ).body;
    return { id, folder };
  };
  const idle = (id: number) =>
    until(async () =>
      (await s.workspace()).conversations.some(
        (item) => item.id === id && !item.busy,
      )
        ? true
        : undefined,
    );
  const turn = async (id: number, from = 0) =>
    (
      await s.request<TurnChanges>(
        "GET",
        `/api/conversations/${id}/changes/turn?from=${from}`,
      )
    ).body;
  const undo = async (id: number, more: object = {}) =>
    (
      await s.request<TurnChanges>(
        "POST",
        `/api/conversations/${id}/changes/undo`,
        { from: 0, ...more },
      )
    ).body.files.map((file) => [file.name, file.state]);

  test("what a command and a write changed is listed, undone and done again", async () => {
    const { id, folder } = await chat();
    await writeFile(join(folder, "kept.txt"), "one\n");
    await s.tool(id, "bash", {
      command: "echo two >> kept.txt; echo new > made.txt; cat kept.txt",
    });
    await idle(id);
    await s.tool(id, "write", { path: "made.txt", content: "newer\nlines\n" });
    await idle(id);
    const list = (
      await s.request<ChangedFiles>("GET", `/api/conversations/${id}/changes`)
    ).body.calls;
    assert.deepEqual(
      list.map((call) => [call.tool, call.files.map((file) => file.kind)]),
      [
        ["bash", ["changed", "added"]],
        ["write", ["changed"]],
      ],
    );
    const found = await turn(id);
    assert.deepEqual(
      found.files.map(({ path: _, ...file }) => file),
      [
        {
          name: "kept.txt",
          kind: "changed",
          added: 1,
          removed: 0,
          state: "done",
        },
        {
          name: "made.txt",
          kind: "added",
          added: 2,
          removed: 0,
          state: "done",
        },
      ],
    );
    const { diff } = (
      await s.request<{ diff: string }>(
        "GET",
        `/api/conversations/${id}/changes/diff?from=0&path=${encodeURIComponent(found.files[0]?.path ?? "")}`,
      )
    ).body;
    assert.match(diff, /^\+two$/m);
    assert.deepEqual(await undo(id), [
      ["kept.txt", "undone"],
      ["made.txt", "undone"],
    ]);
    assert.equal(await readFile(join(folder, "kept.txt"), "utf8"), "one\n");
    await assert.rejects(stat(join(folder, "made.txt")));
    assert.deepEqual(await undo(id, { redo: true }), [
      ["kept.txt", "done"],
      ["made.txt", "done"],
    ]);
    // Only the later turn's part, then one file by name.
    assert.deepEqual(await undo(id, { from: list[1]?.at }), [
      ["made.txt", "undone"],
    ]);
    assert.equal(await readFile(join(folder, "made.txt"), "utf8"), "new\n");
    assert.deepEqual(await undo(id, { paths: [found.files[0]?.path] }), [
      ["kept.txt", "undone"],
      ["made.txt", "since"],
    ]);
  });

  test("what the person did since, or in between, is never lost", async () => {
    const { id, folder } = await chat();
    await s.tool(id, "bash", { command: "echo a > a.txt; echo b > b.txt" });
    await idle(id);
    await writeFile(join(folder, "a.txt"), "the person's\n");
    await writeFile(join(folder, "own.txt"), "the person's\n");
    assert.deepEqual(await undo(id), [
      ["a.txt", "since"],
      ["b.txt", "undone"],
    ]);
    await s.tool(id, "bash", { command: "echo more >> a.txt" });
    await idle(id);
    assert.deepEqual(await undo(id), [
      ["a.txt", "between"],
      ["b.txt", "undone"],
    ]);
    assert.deepEqual(await undo(id, { paths: [join(folder, "a.txt")] }), [
      ["a.txt", "between"],
      ["b.txt", "undone"],
    ]);
    assert.equal(
      await readFile(join(folder, "a.txt"), "utf8"),
      "the person's\nmore\n",
    );
    assert.equal(
      await readFile(join(folder, "own.txt"), "utf8"),
      "the person's\n",
    );
  });

  test("a turn that was stopped can be undone, and not while it runs", async () => {
    const { id, folder } = await chat();
    await s.request("POST", `/api/conversations/${id}/messages`, {
      clientId: "00000000-0000-4000-8000-000000000001",
      text: `call the tool bash ${JSON.stringify({ command: "echo half > half.txt; sleep 30" })}`,
    });
    await until(async () =>
      (await stat(join(folder, "half.txt")).catch(() => undefined)) ===
      undefined
        ? undefined
        : true,
    );
    const { status } = await s.request(
      "POST",
      `/api/conversations/${id}/changes/undo`,
      { from: 0 },
    );
    assert.equal(status, 409);
    await s.request("POST", `/api/conversations/${id}/stop`, {});
    await idle(id);
    assert.deepEqual(await undo(id), [["half.txt", "undone"]]);
  });

  test("a helper's changes are part of the turn that started it", async () => {
    const { id, folder } = await chat();
    await s.request("PUT", `/api/conversations/${id}/tools`, {
      tools: { agent: true },
    });
    await s.tool(id, "agent", {
      task: `call the tool write ${JSON.stringify({ path: "helped.txt", content: "x\n" })}`,
    });
    await idle(id);
    assert.equal(await readFile(join(folder, "helped.txt"), "utf8"), "x\n");
    assert.deepEqual(await undo(id), [["helped.txt", "undone"]]);
  });

  test("switched off, nothing is kept", async () => {
    const { body } = await s.request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    await s.request("PATCH", "/api/preferences", {
      revision: body.revision,
      set: { "undo.keep": false },
    });
    const { id } = await chat();
    await s.tool(id, "bash", { command: "echo a > a.txt" });
    await idle(id);
    assert.deepEqual((await turn(id)).files, []);
  });
});
