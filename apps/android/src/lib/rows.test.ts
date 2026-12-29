import assert from "node:assert/strict";
import type { Item, Live } from "@workstation/protocol";
import { test } from "vitest";
import { rowsOf, wordsOf } from "./rows";

const text = (words: string) => ({
  text: words,
  truncated: false,
  length: words.length,
});
const idle: Live = { busy: false, tools: [], queued: [] };
const busy: Live = { ...idle, busy: true };
const ask: Item = { kind: "user", id: 1, text: text("Fix it") };
const step: Item = {
  kind: "assistant",
  id: 2,
  blocks: [
    { type: "text", text: text("Looking first.") },
    {
      type: "toolCall",
      callId: "c1",
      name: "bash",
      arguments: text('{"command":"pnpm test","description":"Run the tests"}'),
    },
  ],
  stopReason: "toolUse",
  workStartedAt: 1000,
  workFinishedAt: 4000,
};
const result: Item = {
  kind: "toolResult",
  id: 3,
  callId: "c1",
  name: "bash",
  isError: true,
  output: text("1 failed"),
};
const answer: Item = {
  kind: "assistant",
  id: 4,
  blocks: [{ type: "text", text: text("Done.") }],
  stopReason: "stop",
  workStartedAt: 3000,
  workFinishedAt: 6000,
};

test("the work before an answer is one line with its steps and time", () => {
  const rows = rowsOf([ask, step, result, answer], idle);
  assert.deepEqual(
    rows.map((row) => row.kind),
    ["mine", "work", "answer"],
  );
  assert.partialDeepStrictEqual(rows[1], {
    steps: [
      { words: "Looking first.", failed: false },
      { words: "Run the tests", failed: true },
    ],
    ms: 5000,
    going: false,
  });
  assert.partialDeepStrictEqual(rows[2], { text: "Done." });
});

test("work under way says so, also before its first step", () => {
  assert.partialDeepStrictEqual(rowsOf([ask], busy).at(-1), {
    kind: "work",
    going: true,
  });
  assert.partialDeepStrictEqual(rowsOf([ask, step, result], busy).at(-1), {
    kind: "work",
    going: true,
  });
});

test("an answer that failed says why", () => {
  const rows = rowsOf(
    [ask, { ...answer, blocks: [], stopReason: "error", error: "No quota" }],
    { ...idle, failure: { reason: "model_error" } },
  );
  assert.deepEqual(
    rows.map((row) => row.kind),
    ["mine", "problem"],
  );
  assert.partialDeepStrictEqual(rows[1], { text: "No quota" });
});

test("a call is said in words, also when its arguments came cut", () => {
  assert.equal(wordsOf("web_search", text("{}")), "Web search");
  assert.equal(
    wordsOf("read", text('{"path":"/home/me/notes.md","off')),
    "Read: notes.md",
  );
  assert.equal(
    wordsOf("ask_human", text('{"title":"Which colour?"}')),
    "Which colour?",
  );
});
