import assert from "node:assert/strict";
import { test } from "node:test";
import { agentInOutput, delegateArgs, handoffKind } from "./delegate-args.ts";

test("whole arguments give agent, task and mode", () => {
  assert.deepEqual(
    delegateArgs(
      '{"agent":"claude-code","task":"Make a \\"brief\\"","mode":"edit"}',
    ),
    { agent: "claude-code", task: 'Make a "brief"', mode: "edit" },
  );
});

test("arguments cut short still give what is there", () => {
  assert.deepEqual(
    delegateArgs(
      '{"agent":"codex","task":"Collect my calendar and mail, then wr',
    ),
    { agent: "codex", task: "Collect my calendar and mail, then wr" },
  );
});

test("no arguments gives nothing; the output names the agent", () => {
  assert.deepEqual(delegateArgs(undefined), {});
  assert.equal(
    agentInOutput("Claude Code, read-only, in /x\n▸ Bash"),
    "claude-code",
  );
  assert.equal(agentInOutput("…Codex finished (session s)."), "codex");
  assert.equal(agentInOutput("nothing"), undefined);
});

test("an agent call is a hand-over to a child or a coding agent; its other actions are not", () => {
  assert.equal(handoffKind("agent", '{"task":"x"}'), "child");
  assert.equal(
    handoffKind("agent", '{"task":"x","agent":"reviewer"}'),
    "child",
  );
  assert.equal(handoffKind("agent", '{"agent":"codex","task":"x"}'), "outside");
  assert.equal(handoffKind("agent", '{"agent":"auto","task'), "outside");
  assert.equal(handoffKind("agent", '{"action":"wait","id":3}'), undefined);
  // The names the tool had before, in earlier conversations.
  assert.equal(handoffKind("subagent", undefined), "child");
  assert.equal(handoffKind("delegate", undefined), "outside");
  assert.equal(handoffKind("read", '{"path":"a"}'), undefined);
});
