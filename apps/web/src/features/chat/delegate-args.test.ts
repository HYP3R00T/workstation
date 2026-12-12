import assert from "node:assert/strict";
import { test } from "node:test";
import { agentInOutput, delegateArgs } from "./delegate-args.ts";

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
