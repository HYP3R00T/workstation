import assert from "node:assert/strict";
import { test } from "node:test";
import type { TaskInfo } from "@workstation/protocol";
import { stands, taskRows } from "./task-text.ts";

const now = new Date("2026-12-22T18:00:00").getTime();
const task = (id: number, change: Partial<TaskInfo> = {}): TaskInfo => ({
  id,
  kind: "pi.generation",
  status: "waiting",
  conversationId: 1,
  background: false,
  stopping: false,
  conversations: [],
  since: now - 3 * 60_000,
  ...change,
});
const asking = { kind: "pi.tool", signals: ["workstation.ask-answer"] };

test("a task says what it does and for how long, in no engine words", () => {
  assert.equal(stands(task(1, asking), now), "Waiting on your answer, 3m");
  assert.equal(stands(task(1, { phase: "tools" }), now), "Using tools, 3m");
  assert.equal(stands(task(1, { phase: "request" }), now), "Writing, 3m");
  assert.equal(stands(task(1, { stopping: true }), now), "Stopping, 3m");
  assert.equal(
    stands(task(1, { kind: "someone.elses", phase: "poll" }), now),
    "Working in the background, 3m",
  );
  assert.match(
    stands(
      task(1, { kind: "workstation.reminder", until: now + 3_600_000 }),
      now,
    ),
    /^Reminder, .*7:00/,
  );
});

test("an answer and its tool calls are one row, which says what it waits on; a subagent keeps its own", () => {
  const rows = taskRows([
    task(1, { phase: "tools" }),
    task(2, { ...asking, owner: 1 }),
    task(3, { kind: "pi.tool", owner: 1 }),
    task(4, { kind: "pi.tool", owner: 1, conversations: [9] }),
    // Its answer is not in the list: it stands for itself.
    task(5, { kind: "pi.tool", owner: 77 }),
  ]);
  assert.deepEqual(
    rows.map((row) => [row.task.id, row.says.id]),
    [
      [1, 2],
      [4, 4],
      [5, 5],
    ],
  );
});

test("a question deep inside a call, as a step of a tool asks it, is what the answer waits on", () => {
  const rows = taskRows([
    task(1, { phase: "tools" }),
    task(2, { kind: "pi.tool", owner: 1 }),
    task(3, { ...asking, owner: 2 }),
  ]);
  assert.deepEqual(
    rows.map((row) => [row.task.id, row.says.id]),
    [[1, 3]],
  );
});
