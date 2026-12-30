import assert from "node:assert/strict";
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { boardOf, lastAnswer, lastQuestion } from "./board.ts";

const conversation = (change: Partial<ConversationInfo>): ConversationInfo => ({
  id: 1,
  title: "A",
  sectionId: "s1",
  createdAt: 0,
  updatedAt: 0,
  busy: false,
  model: { provider: "p", modelId: "m" },
  thinkingLevel: "off",
  thinkingLevels: ["off"],
  ...change,
});

test("a project's conversations fall into columns by what they are doing", () => {
  const workspace: Workspace = {
    coordinator: 100,
    profile: { name: "Athena", avatar: "a", color: "blue" },
    projects: [
      {
        id: "p1",
        name: "P",
        folders: ["/"],
        createdAt: 0,
      } as Workspace["projects"][number],
    ],
    sections: [
      { id: "s1", projectId: "p1", name: "General", createdAt: 0 },
      { id: "s2", projectId: "p1", name: "Docs", createdAt: 0 },
      { id: "s9", projectId: "other", name: "Else", createdAt: 0 },
    ],
    conversations: [
      conversation({ id: 1, title: "Late", busy: true, busySince: 20 }),
      conversation({
        id: 2,
        title: "Early",
        busy: true,
        busySince: 10,
        delegatedBy: 100,
      }),
      conversation({ id: 3, title: "Asks", busy: true, waiting: true }),
      conversation({
        id: 4,
        title: "Broke",
        failure: "model_error",
        updatedAt: 1,
      }),
      conversation({ id: 5, title: "Halted", stopped: true, updatedAt: 3 }),
      conversation({ id: 6, title: "Unseen", sectionId: "s2", updatedAt: 2 }),
      conversation({ id: 12, title: "Lead", coordinatorOf: "p1" }),
      conversation({ id: 7, title: "Old", updatedAt: 1 }),
      conversation({ id: 8, title: "New", updatedAt: 9 }),
      conversation({ id: 9, title: "Elsewhere", sectionId: "s9" }),
      conversation({ id: 10, title: "No project", sectionId: undefined }),
      conversation({ id: 11, title: "Put away", archived: true }),
    ],
  };
  const board = boardOf(workspace, "p1", new Set([6, 12]));
  const titles = (column: keyof typeof board) =>
    board[column].map((card) => card.conversation.title);
  assert.deepEqual(titles("working"), ["Early", "Late"]);
  assert.deepEqual(titles("waiting"), ["Asks"]);
  assert.deepEqual(titles("failed"), ["Broke"]);
  assert.deepEqual(titles("done"), ["New", "Halted", "Unseen", "Old", "Lead"]);
  // Only the Lead says that it finished and was not opened.
  assert.deepEqual(
    board.done.map((card) => card.state.kind),
    ["idle", "idle", "idle", "idle", "unread"],
  );
  assert.equal(board.working[0]?.from, "Athena");
  assert.equal(board.done[2]?.section, "Docs");
  assert.equal(board.done[1]?.stopped, true);
});

test("the last answer of a page is its newest assistant text, as one plain line", () => {
  const text = (value: string) => ({
    text: value,
    truncated: false,
    length: value.length,
  });
  assert.equal(
    lastAnswer([
      {
        kind: "assistant",
        id: 1,
        stopReason: "stop",
        blocks: [{ type: "text", text: text("Old") }],
      },
      { kind: "user", id: 2, text: "Again" } as never,
      {
        kind: "assistant",
        id: 3,
        stopReason: "stop",
        blocks: [
          { type: "thinking", text: text("hmm") },
          { type: "text", text: text("## Done\n\n- **one**\n- two") },
        ],
      },
      {
        kind: "assistant",
        id: 4,
        stopReason: "toolUse",
        blocks: [
          {
            type: "toolCall",
            callId: "c",
            name: "read",
            arguments: text("{}"),
          },
        ],
      },
    ]),
    "Done - one - two",
  );
  assert.equal(lastAnswer([]), undefined);
});

test("the last question of a page is the title of its newest ask_human call", () => {
  const text = (value: string) => ({
    text: value,
    truncated: false,
    length: value.length,
  });
  const ask = (id: number, args: string) => ({
    kind: "assistant" as const,
    id,
    stopReason: "toolUse",
    blocks: [
      {
        type: "toolCall" as const,
        callId: `c${id}`,
        name: "ask_human",
        arguments: text(args),
      },
    ],
  });
  assert.equal(
    lastQuestion([
      ask(1, JSON.stringify({ title: "Old?", kind: "confirm" })),
      ask(2, JSON.stringify({ title: "Which branch?", kind: "text" })),
    ]),
    "Which branch?",
  );
  assert.equal(lastQuestion([ask(1, '{"title": "cut')]), undefined);
  assert.equal(lastQuestion([]), undefined);
});
