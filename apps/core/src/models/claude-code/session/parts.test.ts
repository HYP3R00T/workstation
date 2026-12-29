// The parts of running on Claude Code that need no Core: names of steps, what a session is told, what a transcript says.
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "vitest";
import type { Message } from "../../engine/ai.ts";
import { Mode } from "../mode.ts";
import { limitHeaders } from "../models.ts";
import { asMeant } from "./answer.ts";
import { inputFrom, newNames, shownAs, toolsFor } from "./names.ts";
import { readyStep } from "./reach.ts";
import {
  atLastAnswer,
  changedPart,
  handover,
  type Input,
  markOf,
  marks,
  meanwhile,
  newSince,
  readRequest,
  withdrawn,
} from "./request.ts";
import { neverRan, parseTranscript } from "./transcript.ts";

const user = (text: string, timestamp = 1): Input => ({
  role: "user",
  content: text,
  timestamp,
});
const said = (text: string, provider = "claude-code") =>
  ({
    role: "assistant",
    provider,
    content: [{ type: "text", text }],
  }) as unknown as Message;

test("a step goes by Workstation's name, and a hook's change goes back into it", () => {
  const edit = { file_path: "/a", old_string: "x", new_string: "y" };
  assert.deepEqual(shownAs("Edit", edit), {
    name: "edit",
    args: { path: "/a", edits: [{ oldText: "x", newText: "y" }] },
    own: false,
  });
  assert.deepEqual(
    inputFrom("Edit", edit, {
      path: "/b",
      edits: [{ oldText: "x", newText: "z" }],
    }),
    { file_path: "/b", old_string: "x", new_string: "z" },
  );
  const bash = { command: "ls", timeout: 5000, description: "List" };
  assert.equal(inputFrom("Bash", bash, { command: "ls", timeout: 5 }), bash);
  // What it says a command is for is kept for the owner, and changes nothing about the step.
  assert.equal(shownAs("Bash", bash)?.about, "List");
  assert.equal(
    inputFrom("Bash", bash, { command: "ls", timeout: 5, description: "List" }),
    bash,
  );
  assert.equal(shownAs("mcp__ws__wait", {})?.own, true);
  assert.equal(shownAs("mcp__linear__find", {})?.name, "claude_step");
  assert.equal(shownAs("ToolSearch", {}), undefined);
});

test("a tool that is switched off in Workstation is not given to Claude Code", () => {
  assert.deepEqual(toolsFor(new Set(["read", "bash"])), [
    "Bash",
    "Read",
    "ToolSearch",
  ]);
});

test("one that reads and has no shell can ask what is in a folder, and only in one it may read", async () => {
  assert.deepEqual(toolsFor(new Set(["read"])), ["Read", "Glob", "ToolSearch"]);
  assert.deepEqual(shownAs("Glob", { path: "/srv/mail", pattern: "*.eml" }), {
    name: "read",
    args: { path: "/srv/mail/*.eml" },
    own: false,
  });
  const where = { folder: tmpdir(), conversation: 1 };
  const given = { secrets: {}, shorten: async () => undefined };
  const ready = (input: Record<string, unknown>) =>
    readyStep("Glob", input, where, given);
  assert.equal((await ready({ pattern: "*" })).path, tmpdir());
  for (const pattern of ["/etc/*", "~/*", "../*", "a/../../b"])
    await assert.rejects(ready({ pattern }), /inside it/);
});

test("a tool that was switched on is told by the name it has in Claude Code", () => {
  assert.deepEqual(
    newNames(new Set(["read"]), new Set(["read", "edit", "browser"])),
    ["Edit", "mcp__ws__browser"],
  );
});

test("a tool whose description changed stays; one that was taken away goes", () => {
  const tool = (name: string, description: string) => ({ name, description });
  const messages = [
    { toolsAdded: [tool("bash", "old"), tool("trace", "old")] },
    {
      toolsRemoved: [tool("bash", "old"), tool("trace", "old")],
      toolsAdded: [tool("bash", "new")],
    },
  ].map(
    (change) =>
      ({ role: "system", content: "", ...change }) as unknown as Message,
  );
  assert.deepEqual(readRequest(messages).tools, [tool("bash", "new")]);
});

test("a session is given what is new, unless what it knows is no longer how the talk begins", () => {
  const inputs = [user("a", 1), user("b", 2), user("c", 3)];
  const saved = { inputs: 2, last: markOf(inputs[1] as Input) };
  assert.deepEqual(newSince(saved, inputs), [inputs[2]]);
  assert.equal(newSince(saved, [user("a", 1), user("x", 9)]), undefined);
  assert.equal(newSince({ inputs: 0 }, inputs), undefined);
});

test("changed instructions are told, and taken away ones ask for a new beginning", () => {
  const first = marks("one\n\ntwo");
  assert.equal(changedPart("one\n\ntwo", first), undefined);
  assert.match(changedPart("one\n\nthree", first) ?? "", /three/);
  assert.equal(withdrawn("one\n\nthree", first, first), false);
  assert.equal(withdrawn("one", first, first), true);
});

test("a handover is short: the summary, what fits of the newest, and where to find the rest", () => {
  const long = Array.from({ length: 200 }, (_, index) => [
    user(`question ${index} ${"x".repeat(900)}`, index),
    said(`answer ${index}`),
  ]).flat();
  const told = handover(long, undefined) ?? "";
  assert.ok(told.length < 50_000, String(told.length));
  assert.match(told, /question 0 /);
  assert.match(told, /answer 199/);
  assert.match(told, /messages are left out here[\s\S]*search_conversations/);
  const summed =
    handover(long, { text: "They spoke of x.", inputs: 199 }) ?? "";
  assert.match(summed, /They spoke of x\./);
  assert.doesNotMatch(summed, /question 198 /);
  assert.match(summed, /question 199 /);
  assert.equal(handover([], undefined), undefined);
});

test("what another model said meanwhile is told, and what waits for an answer stays apart", () => {
  const talk = [
    user("a", 1),
    said("A"),
    user("b", 2),
    said("B", "openai"),
    user("c", 3),
    { role: "system", content: "changed" } as unknown as Message,
  ];
  const { before, waiting } = atLastAnswer(talk);
  assert.deepEqual(waiting, [talk[4]]);
  assert.match(meanwhile(before, 1, "claude-code") ?? "", /b[\s\S]*B/);
  assert.equal(meanwhile(before.slice(0, 2), 1, "claude-code"), undefined);
});

test("a transcript tells what a step came to, also with its last line cut off", () => {
  const lines = [
    { type: "user", message: { content: "do it" } },
    {
      type: "assistant",
      message: { content: [{ type: "tool_use", id: "t1" }] },
    },
    {
      type: "user",
      message: {
        content: [{ type: "tool_result", tool_use_id: "t1", content: "done" }],
      },
    },
  ].map((line) => JSON.stringify(line));
  const cut = parseTranscript(`${lines.join("\n")}\n{"type":"assis`);
  assert.deepEqual(cut.results.get("t1"), { content: "done", isError: false });
  assert.equal(cut.answer, undefined);
  const end = JSON.stringify({
    type: "assistant",
    message: {
      content: [{ type: "text", text: "All done." }],
      stop_reason: "end_turn",
    },
  });
  assert.equal(parseTranscript([...lines, end].join("\n")).answer, "All done.");
});

test("a step that Core never let go did not run; a command that met a closed port did", () => {
  const isError = true;
  assert.equal(
    neverRan({
      content: "PreToolUse:Bash hook error: connect ECONNREFUSED",
      isError,
    }),
    true,
  );
  assert.equal(
    neverRan({ content: "Exit code 7\nECONNREFUSED 127.0.0.1", isError }),
    false,
  );
});

test("the mode keeps each program's own choice of model", () => {
  let runsOn = "claude-code";
  const mode = new Mode(
    () => runsOn,
    () => "claude-haiku-5-5",
  );
  const usual = { provider: "openai", modelId: "gpt-6" };
  const claude = (modelId: string) => ({ provider: "claude-code", modelId });
  assert.deepEqual(mode.now(usual, usual), claude("claude-haiku-5-5"));
  assert.deepEqual(
    mode.now({ provider: "anthropic", modelId: "claude-opus-5-6" }, usual),
    claude("claude-opus-5-6"),
  );
  // The servers of plugins it has itself; the owner's own it gets from Workstation.
  assert.equal(mode.lacks("find", { id: "x", plugin: "a@b" }), true);
  assert.equal(mode.lacks("find", { id: "x" }), false);
  runsOn = "pi";
  assert.deepEqual(mode.now(claude("claude-opus-5-6"), usual), usual);
  assert.equal(mode.lacks("find", { id: "x", plugin: "a@b" }), false);
  assert.equal(mode.lacks("claude_step", { id: "claude-code" }), true);
});

test("both windows of the plan are read, also where only the one it warns about is told", () => {
  const key = "anthropic-ratelimit-unified";
  assert.deepEqual(
    limitHeaders({
      rateLimitType: "five_hour",
      resetsAt: 10,
      unifiedWindows: {
        five_hour: { utilization: 0.03, resetsAt: 10 },
        seven_day: { utilization: 0.21, resetsAt: 20 },
      },
    }),
    {
      [`${key}-5h-utilization`]: "0.03",
      [`${key}-5h-reset`]: "10",
      [`${key}-7d-utilization`]: "0.21",
      [`${key}-7d-reset`]: "20",
    },
  );
  assert.deepEqual(
    limitHeaders({ rateLimitType: "seven_day", utilization: 0.8, resetsAt: 5 }),
    { [`${key}-7d-utilization`]: "0.8", [`${key}-7d-reset`]: "5" },
  );
  assert.deepEqual(limitHeaders({ rateLimitType: "five_hour" }), {});
});

test("an object or a list that a model wrote as text is what it meant", () => {
  const schema = {
    properties: {
      report: { type: "object" },
      ids: { type: "array" },
      note: { type: "string" },
    },
  };
  assert.deepEqual(
    asMeant({ report: '{"outcome":"done"}', ids: "[1,2]", note: "{}" }, schema),
    { report: { outcome: "done" }, ids: [1, 2], note: "{}" },
  );
  const wrong = { report: "done", ids: "{}", other: "[]" };
  assert.deepEqual(asMeant(wrong, schema), wrong);
  assert.deepEqual(asMeant(wrong, undefined), wrong);
});
