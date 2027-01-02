import assert from "node:assert/strict";
import type { ConversationInfo, TaskInfo } from "@workstation/protocol";
import { test } from "vitest";
import { liveRows } from "./live-rows.ts";

const thread = (id: number, change: Partial<ConversationInfo>) =>
  ({ id, title: `T${id}`, busy: false, ...change }) as ConversationInfo;
const task = (
  id: number,
  conversationId: number,
  change: Partial<TaskInfo> = {},
): TaskInfo => ({
  id,
  kind: "pi.tool",
  status: "running",
  conversationId,
  background: false,
  stopping: false,
  conversations: [],
  ...change,
});
const agent = (id: number, conversationId: number, child: number) =>
  task(id, conversationId, {
    kind: "workstation.agent",
    status: "sleeping",
    background: true,
    conversations: [child],
    signals: ["workstation.agent-stop"],
    since: 10,
  });

test("rows are sorted by the state the rest of the app gives them", () => {
  const rows = liveRows({
    conversations: [
      thread(1, { busy: true }),
      thread(2, { busy: true, waiting: true }),
      thread(3, { busy: true, waiting: true, parked: true }),
      thread(4, {}),
      thread(5, { busy: true }),
      thread(6, {}),
    ],
    tasks: [
      task(10, 1, { since: 50 }),
      task(11, 2),
      task(12, 2),
      task(13, 3),
      task(14, 4, { status: "sleeping", until: 900 }),
      task(15, 5, { since: 20 }),
      // Work in the background of a conversation that is not answering still runs.
      task(16, 6, { since: 30, background: true }),
    ],
  });
  assert.deepEqual(
    rows.map(({ state, conversationId, busy }) => [
      state,
      conversationId,
      busy,
    ]),
    [
      ["waiting", 2, true],
      ["working", 5, true],
      ["working", 6, false],
      ["working", 1, true],
      ["parked", 3, true],
      ["later", 4, false],
    ],
  );
  assert.deepEqual(liveRows(undefined), []);
});

test("helpers fold into the conversation they work for, and only while they work", () => {
  const conversations = [thread(1, { busy: true }), thread(2, {})];
  const rows = liveRows({
    conversations,
    tasks: [
      task(10, 1),
      // Has answered and sleeps.
      agent(20, 1, 120),
      agent(21, 2, 121),
      // At work, with a helper of its own that asks the owner.
      agent(22, 1, 122),
      task(23, 1, {
        kind: "workstation.agent-message",
        status: "sleeping",
        owner: 22,
        since: 70,
      }),
      task(24, 122, { conversations: [123] }),
      task(25, 123, { signals: ["workstation.ask-answer"] }),
    ],
  });
  assert.deepEqual(
    rows.map(({ conversationId, state, helpers }) => [
      conversationId,
      state,
      helpers.map(({ id }) => id),
    ]),
    [[1, "waiting", [122, 123]]],
  );
});

test("a helper inside Claude Code keeps the work of a free conversation in view", () => {
  const helpers = [{ id: "a", title: "Read the logs", since: 5 }];
  const [row] = liveRows({
    conversations: [thread(1, { helpers })],
    tasks: [],
  });
  assert.equal(row?.state, "working");
  assert.equal(row?.busy, false);
  assert.equal(row?.helpers.length, 1);
});
