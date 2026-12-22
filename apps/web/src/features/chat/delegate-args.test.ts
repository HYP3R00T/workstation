import assert from "node:assert/strict";
import { test } from "node:test";
import { delegateArgs, isHandoffCall } from "./delegate-args.ts";

test("whole arguments give agent and task", () => {
  assert.deepEqual(
    delegateArgs('{"agent":"reviewer","task":"Make a \\"brief\\""}'),
    { agent: "reviewer", task: 'Make a "brief"' },
  );
});

test("arguments cut short still give what is there, and none give nothing", () => {
  assert.deepEqual(
    delegateArgs('{"agent":"reviewer","task":"Collect my calendar, then wr'),
    { agent: "reviewer", task: "Collect my calendar, then wr" },
  );
  assert.deepEqual(delegateArgs(undefined), {});
});

test("an agent call that starts one is a hand-over; its other actions are not", () => {
  assert.equal(isHandoffCall("agent", '{"task":"x"}'), true);
  assert.equal(isHandoffCall("agent", '{"task":"x","agent":"reviewer"}'), true);
  assert.equal(isHandoffCall("agent", '{"action":"wait","id":3}'), false);
  // The name the tool had before, in earlier conversations.
  assert.equal(isHandoffCall("subagent", undefined), true);
  assert.equal(isHandoffCall("read", '{"path":"a"}'), false);
});
