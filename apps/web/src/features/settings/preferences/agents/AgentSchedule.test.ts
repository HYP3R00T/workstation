// Which conversation and schedules the row of an agent shows, and which agents have the row.
import assert from "node:assert/strict";
import type { AgentState, Schedule, Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { canBeScheduled, workOf } from "./AgentSchedule.tsx";

const agent = {
  name: "ledger",
  scope: "user",
  status: "ok",
  enabled: true,
} as AgentState;

test("an agent shows the schedules of the conversation in which it works for Athena", () => {
  const workspace = {
    coordinator: 1,
    conversations: [
      { id: 2, agent: "ledger" }, // One that the owner opened with it.
      { id: 3, agent: "ledger", delegatedBy: 1, archived: true },
      { id: 4, agent: "ledger", delegatedBy: 1 },
    ],
  } as Workspace;
  const schedules = [2, 3, 4].map((conversationId) => ({
    id: `s${conversationId}`,
    where: { kind: "conversation", conversationId },
  })) as Schedule[];
  const { conversation, schedules: shown } = workOf(
    agent,
    workspace,
    schedules,
  );
  assert.equal(conversation, 4);
  assert.deepEqual(
    shown.map(({ id }) => id),
    ["s4"],
  );
  assert.deepEqual(workOf({ name: "mail" }, workspace, schedules), {
    conversation: undefined,
    schedules: [],
  });
});

test("only an agent of the owner's that can have a conversation of its own can have a schedule", () => {
  assert.equal(canBeScheduled(agent), true);
  for (const other of [
    { mode: "ask" },
    { enabled: false },
    { scope: "builtin" },
    { scope: "project" },
  ])
    assert.equal(canBeScheduled({ ...agent, ...other } as AgentState), false);
});
