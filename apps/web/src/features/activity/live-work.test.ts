import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConversationInfo, TaskInfo } from "@workstation/protocol";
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
