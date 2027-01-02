import assert from "node:assert/strict";
import type { ConversationInfo, TaskInfo } from "@workstation/protocol";
import { test } from "vitest";
import { liveWork } from "./live-work.ts";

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

test("threads are sorted by the state the rest of the app gives them", () => {
  const groups = liveWork(
    {
      conversations: [
        thread(1, { busy: true }),
        thread(2, { busy: true, waiting: true }),
        thread(3, { busy: true, waiting: true, parked: true }),
        thread(4, {}),
        thread(5, { busy: true }),
        thread(6, {}),
        // 7 is a subagent, which the list leaves out.
      ],
      tasks: [
        task(10, 1, { since: 50 }),
        task(11, 2),
        task(12, 2),
        task(13, 3),
        task(14, 4, { status: "sleeping", until: 900 }),
        task(15, 5, { since: 20 }),
        // Work in the background of a thread that is not answering still runs.
        task(16, 6, { since: 30 }),
        task(17, 7, { signals: ["workstation.ask-answer"], since: 10 }),
      ],
    },
    100,
  );
  assert.deepEqual(
    groups.map((group) => [
      group.state,
      group.threads.map((item) => item.conversationId),
    ]),
    [
      ["waiting", [7, 2]],
      ["working", [5, 6, 1]],
      ["parked", [3]],
      ["later", [4]],
    ],
  );
  assert.equal(groups[0]?.threads[0]?.tasks.length, 1);
  assert.deepEqual(liveWork(undefined, 0), []);
});

test("a background agent that has answered is not under way, and one at work dates from its message", () => {
  const agent = (id: number, conversationId: number) =>
    task(id, conversationId, {
      kind: "workstation.agent",
      status: "sleeping",
      background: true,
      conversations: [id + 100],
      signals: ["workstation.agent-stop"],
      since: 10,
    });
  const conversations = [thread(1, {}), thread(2, {})];
  assert.deepEqual(
    liveWork({ conversations, tasks: [agent(20, 1), agent(21, 1)] }, 100),
    [],
  );
  const groups = liveWork(
    {
      conversations,
      tasks: [
        agent(20, 1),
        agent(22, 2),
        task(23, 2, {
          kind: "workstation.agent-message",
          status: "sleeping",
          owner: 22,
          since: 70,
        }),
      ],
    },
    100,
  );
  assert.deepEqual(
    groups.flatMap((group) =>
      group.threads.map((item) => [
        group.state,
        item.conversationId,
        item.tasks.map((each) => [each.id, each.since]),
      ]),
    ),
    [
      [
        "working",
        2,
        [
          [22, 70],
          [23, 70],
        ],
      ],
    ],
  );
  // Still starting, or being stopped: it is shown.
  for (const change of [{ status: "running" }, { stopping: true }] as const)
    assert.equal(
      liveWork({ conversations, tasks: [{ ...agent(20, 1), ...change }] }, 100)
        .length,
      1,
    );
});
