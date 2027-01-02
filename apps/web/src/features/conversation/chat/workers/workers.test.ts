import assert from "node:assert/strict";
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { test } from "vitest";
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

test("a worker that waits has its question, also when its Lead asked it", () => {
  const space = workspace([
    conversation({ id: 2, workerOf: 1, busy: true, waiting: true }),
    conversation({ id: 3, workerOf: 1 }),
  ]);
  const asked = (title: string, state: string, rest: object) => ({
    title,
    state,
    conversationId: 1,
    ...rest,
  });
  const questions = [
    asked("Old?", "resolved", { conversationId: 2 }),
    asked("Which one?", "pending", { conversationId: 2 }),
    asked("How?", "pending", { worker: { conversationId: 3 } }),
  ] as unknown as NonNullable<Workspace["questions"]>;
  assert.deepEqual(
    workersOf(1, { ...space, questions }, undefined).map(
      ({ question, state }) => [state.kind, question],
    ),
    [
      ["waiting", "Which one?"],
      ["waiting", "How?"],
    ],
  );
});

test("subagents wait when their own task is parked on a question", () => {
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
  );
  assert.deepEqual(
    found.map((worker) => [worker.title, worker.state.kind]),
    [
      ["Look around", "waiting"],
      ["Subagent 8", "done"],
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

test("a background agent filed as a worker conversation gets one row, the conversation's", () => {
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
  );
  assert.deepEqual(
    found.map((worker) => [worker.key, worker.state.kind]),
    [["conversation:9", "done"]],
  );
});

test("what goes on inside Claude Code is a worker too, and an agent among it can be opened", () => {
  const found = workersOf(
    1,
    workspace([
      conversation({
        id: 1,
        helpers: [
          { id: "a1", title: "Read the log", since: 5, step: "toolu_1" },
          { id: "b2", title: "npm test", since: 6 },
        ],
      }),
    ]),
    [],
  );
  assert.deepEqual(
    found.map((worker) => [
      worker.title,
      worker.state,
      worker.kind === "helper" ? worker.step : "none",
    ]),
    [
      ["Read the log", { kind: "working", since: 5 }, "toolu_1"],
      ["npm test", { kind: "working", since: 6 }, undefined],
    ],
  );
});
