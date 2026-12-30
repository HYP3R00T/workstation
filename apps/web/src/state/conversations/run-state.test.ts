import assert from "node:assert/strict";
import type { ConversationInfo } from "@workstation/protocol";
import { test } from "vitest";
import { elapsed, markState, runState, statusOf } from "./run-state.ts";

const conversation = (change: Partial<ConversationInfo>): ConversationInfo => ({
  id: 1,
  title: "A",
  createdAt: 0,
  updatedAt: 0,
  busy: false,
  model: { provider: "p", modelId: "m" },
  thinkingLevel: "off",
  thinkingLevels: ["off"],
  ...change,
});

test("elapsed reads as seconds, minutes, then hours", () => {
  assert.equal(elapsed(12_400), "12s");
  assert.equal(elapsed(3 * 60_000 + 5_000), "3m");
  assert.equal(elapsed(60 * 60_000), "1h");
  assert.equal(elapsed(65 * 60_000), "1h 5m");
  assert.equal(elapsed(-5), "0s");
});

test("a conversation's state: waiting beats working, failure beats unread", () => {
  assert.deepEqual(runState(conversation({ busy: true, busySince: 5 }), true), {
    kind: "working",
    since: 5,
  });
  assert.deepEqual(
    runState(conversation({ busy: true, waiting: true }), false),
    { kind: "waiting" },
  );
  assert.deepEqual(runState(conversation({ failure: "error" }), true), {
    kind: "failed",
    reason: "error",
  });
  assert.deepEqual(runState(conversation({}), true), { kind: "unread" });
  assert.deepEqual(runState(conversation({}), false), { kind: "idle" });
});

test("each run state has one status colour and icon", () => {
  assert.equal(statusOf("working"), "working");
  assert.equal(statusOf("waiting"), "waiting");
  assert.equal(statusOf("failed"), "failed");
  assert.equal(statusOf("unread"), "new");
  assert.equal(statusOf("idle"), "done");
  assert.equal(statusOf("idle", true), "stopped");
  assert.equal(statusOf("stopped"), "stopped");
});

test("a worker that finished with open questions is done, not waiting on the owner", () => {
  assert.deepEqual(runState(conversation({ asking: true }), true), {
    kind: "unread",
  });
  assert.deepEqual(runState(conversation({ asking: true }), false), {
    kind: "idle",
  });
  assert.deepEqual(
    runState(conversation({ asking: true, busy: true, busySince: 1 }), false),
    { kind: "working", since: 1 },
  );
});

test("only Athena and the Leads show that they finished and were not opened", () => {
  const all = new Set([1, 2, 3]);
  const mark = (change: Partial<ConversationInfo>) =>
    markState({ coordinator: 1 }, conversation(change), all).kind;
  assert.equal(mark({ id: 1 }), "unread");
  assert.equal(mark({ id: 2, coordinatorOf: "p1" }), "unread");
  assert.equal(mark({ id: 3 }), "idle");
  assert.equal(mark({ id: 3, workerOf: 2 }), "idle");
});
