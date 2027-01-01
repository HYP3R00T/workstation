// A result of each of Claude Code's tools, as its hooks get it: the words in it, and the same with a hook's in their
// place. In any other shape Claude Code would show the model the old one, and say nothing.
import assert from "node:assert/strict";
import { test } from "vitest";
import { DONE_THERE, OTHER_STEP, switchOf } from "./names.ts";
import { arrived, saidBy, withWords } from "./results.ts";
import { RoomLeft } from "./room-left.ts";

const file = { filePath: "/a", startLine: 1, totalLines: 9 };
const TOOLS: Record<
  string,
  { result: object; said: string; changed?: object }
> = {
  Bash: {
    result: {
      ...{ stdout: "one", stderr: "two", interrupted: false },
      ...{ isImage: false, persistedOutputPath: "/tmp/one" },
    },
    said: "one\ntwo",
    changed: {
      ...{ stdout: "new\nline", stderr: "", interrupted: false },
      isImage: false,
    },
  },
  Read: {
    result: { type: "text", file: { ...file, content: "old", numLines: 1 } },
    said: "old",
    changed: {
      type: "text",
      file: { ...file, content: "new\nline", numLines: 2 },
    },
  },
  Glob: {
    result: { filenames: ["/a", "/b"], numFiles: 2, truncated: false },
    said: "/a\n/b",
    changed: { filenames: ["new", "line"], numFiles: 2, truncated: false },
  },
  WebFetch: {
    result: { result: "old", url: "https://a.example", code: 200 },
    said: "old",
    changed: { result: "new\nline", url: "https://a.example", code: 200 },
  },
  WebSearch: {
    result: { query: "q", results: ["old"], durationSeconds: 1 },
    said: "old",
    changed: { query: "q", results: ["new\nline"], durationSeconds: 1 },
  },
  // These say only that they are done: there is no place for words.
  Write: { result: { type: "create", filePath: "/a" }, said: "Written: /a" },
  Edit: { result: { filePath: "/a" }, said: "Written: /a" },
  NotebookEdit: { result: { notebook_path: "/a" }, said: "Written: /a" },
};
/** Workstation has its own in their place. */
const NOT_OFFERED = new Set(["agent", OTHER_STEP]);

test("each tool's result is changed in its own shape, or not at all", () => {
  for (const [tool, { result, said, changed }] of Object.entries(TOOLS)) {
    assert.equal(saidBy(tool, result), said, tool);
    assert.deepEqual(withWords(tool, result, "new\nline"), changed, tool);
  }
  const ours = new Set(Object.keys(TOOLS).map(switchOf));
  for (const name of DONE_THERE)
    assert.ok(ours.has(name) || NOT_OFFERED.has(name), name);
  // A service's come as text or in parts.
  assert.equal(withWords("mcp__mail__look", "old", "new"), "new");
  const parts = [{ type: "text", text: "old" }];
  assert.equal(saidBy("mcp__mail__look", parts), "old");
  assert.deepEqual(withWords("mcp__mail__look", parts, "new"), [
    { type: "text", text: "new" },
  ]);
  // A picture, and a tool nobody knows.
  assert.equal(
    withWords("Read", { type: "image", file: {} }, "new"),
    undefined,
  );
  assert.equal(withWords("Bash", { isImage: true }, "new"), undefined);
  assert.equal(withWords("Skill", { success: true }, "new"), undefined);
});

test("a command that failed still says so once its output is changed", () => {
  const end = "[It ended with exit code 3.]";
  const result = { stdout: `old\n${end}`, stderr: "" };
  assert.deepEqual(withWords("Bash", result, "new"), {
    stdout: `new\n${end}`,
    stderr: "",
  });
});

test("whether a change reached the model is seen in what it got", () => {
  assert.equal(arrived("     1→new\n     2→line", "new\nline"), true);
  assert.equal(arrived("1\tnew\n2\tline", "new\nline"), true);
  assert.equal(arrived("old", "new"), false);
  assert.equal(arrived("(nothing)", ""), true);
});

test("there is clear room for more only where the last answer says so", () => {
  const room = new RoomLeft();
  assert.equal(room.isClear(200_000), false);
  const tells = (input: number, output: number) => {
    const usage = { input_tokens: 5, cache_read_input_tokens: input };
    room.hear({
      type: "stream_event",
      event: { type: "message_start", message: { usage } },
    });
    room.hear({
      type: "stream_event",
      event: { type: "message_delta", usage: { output_tokens: output } },
    });
  };
  tells(100_000, 1000);
  assert.equal(room.isClear(200_000), true);
  tells(149_000, 2000);
  assert.equal(room.isClear(200_000), false);
});
