import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  ConversationInfo,
  DelegateList,
  Workspace,
} from "@workstation/protocol";
import { titleOf, workersOf } from "./workers.ts";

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

const workspace = (
  conversations: ConversationInfo[],
  tasks: Workspace["tasks"] = [],
): Workspace => ({
  coordinator: 1,
  profile: { name: "Athena", avatar: "a", color: "blue" },
  projects: [],
  sections: [],
  conversations,
  tasks,
});

test("a conversation's workers: those it delegated to or coordinates, in their states", () => {
  const found = workersOf(
    1,
    workspace([
      conversation({ id: 1 }),
      conversation({
        id: 2,
        title: "Busy",
        delegatedBy: 1,
        busy: true,
        busySince: 5,
      }),
      conversation({
        id: 3,
        title: "Asks",
        workerOf: 1,
        busy: true,
        waiting: true,
      }),
      conversation({
        id: 4,
        title: "Broke",
        delegatedBy: 1,
        failure: "model_error",
      }),
      conversation({ id: 5, title: "Done", delegatedBy: 1 }),
      conversation({ id: 7, title: "Halted", delegatedBy: 1, stopped: true }),
      conversation({
        id: 6,
        title: "Someone else's",
        delegatedBy: 9,
        busy: true,
      }),
    ]),
    undefined,
    undefined,
  );
  assert.deepEqual(
    found.map((worker) => [worker.title, worker.state.kind]),
    [
      ["Busy", "working"],
      ["Asks", "waiting"],
      ["Broke", "failed"],
      ["Done", "done"],
      ["Halted", "stopped"],
    ],
  );
});

test("subagents wait when their own task is parked on a question; runs say who ran them", () => {
  const delegates: DelegateList = {
    agents: [{ id: "codex", label: "Codex" } as DelegateList["agents"][number]],
    runs: [
      {
        id: "r1",
        conversationId: 1,
        taskId: 40,
        agent: "codex",
        mode: "read-only",
        task: "# Check the tests\nmore",
        callId: "c",
        cwd: "/",
        status: "failed",
        startedAt: 1,
      } as DelegateList["runs"][number],
    ],
    terminal: false,
  };
  const found = workersOf(
    1,
    workspace(
      [],
      [
        {
          id: 50,
          kind: "pi.tool",
          status: "sleeping",
          conversationId: 7,
          background: false,
          stopping: false,
          conversations: [],
          signals: ["workstation.ask-answer"],
        },
      ],
    ),
    [
      {
        id: 7,
        taskId: 30,
        task: "Look around",
        running: true,
        background: false,
      },
      { id: 8, taskId: 31, task: "", running: false, background: false },
    ],
    delegates,
  );
  assert.deepEqual(
    found.map((worker) => [worker.title, worker.label, worker.state.kind]),
    [
      ["Look around", undefined, "waiting"],
      ["Subagent 8", undefined, "done"],
      ["Check the tests", "Codex", "failed"],
    ],
  );
  assert.equal(titleOf("  \n", "x"), "x");
  assert.equal(
    titleOf(
      '<message from="agent" name="A" trust="peer">\nRead the docs\nmore',
      "x",
    ),
    "Read the docs",
  );
});

test("a background agent filed as a worker conversation gets one chip, the conversation's", () => {
  const found = workersOf(
    1,
    workspace([conversation({ id: 9, title: "Worker", workerOf: 1 })]),
    [
      {
        id: 9,
        taskId: 30,
        task: "Worker",
        running: true,
        background: true,
      },
    ],
    undefined,
  );
  assert.deepEqual(
    found.map((worker) => [worker.key, worker.state.kind]),
    [["conversation:9", "done"]],
  );
});
