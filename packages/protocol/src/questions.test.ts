import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AskQuestion,
  QuestionInfo,
  questionKey,
  SaveQuestion,
  Workspace,
} from "./index.ts";

const question: AskQuestion = {
  title: "Ship it?",
  kind: "single",
  options: [
    { id: "go", label: "Ship", effect: "approve" },
    { id: "wait", label: "Not yet", effect: "hold" },
    { id: "no", label: "Decline", effect: "decline" },
  ],
  revision: "abc123",
  link: { conversationId: 4, label: "Worker" },
};

test("a question's key is its conversation and call", () => {
  assert.equal(
    questionKey({ conversationId: 12, callId: "call_1" }),
    "12:call_1",
  );
});

test("options take an effect, and an old question without one still parses", () => {
  assert.deepEqual(AskQuestion.parse(question), question);
  assert.equal(
    AskQuestion.safeParse({
      ...question,
      options: [{ id: "x", label: "X", effect: "maybe" }],
    }).success,
    false,
  );
  assert.equal(
    AskQuestion.safeParse({ title: "Old", kind: "confirm" }).success,
    true,
  );
});

test("the workspace lists shared questions, and one without the list still parses", () => {
  const info: QuestionInfo = {
    key: "3:c1",
    conversationId: 3,
    callId: "c1",
    title: "Ship it?",
    question,
    projectId: "p1",
    projectName: "Demo",
    origin: { conversationId: 4, title: "Fix the bug", kind: "worker" },
    worker: { conversationId: 4, anchor: 17 },
    handoff: "h-1",
    state: "resolved",
    resolution: {
      outcome: "answered",
      label: "Ship",
      at: 2,
      by: { client: "message" },
    },
    askedAt: 1,
    savedAt: 1,
  };
  assert.deepEqual(QuestionInfo.parse(info), info);
  assert.equal(
    QuestionInfo.safeParse({ ...info, state: "parked" }).success,
    false,
  );
  const shape = Workspace.shape.questions;
  assert.equal(shape.safeParse(undefined).success, true);
  assert.equal(shape.safeParse([info]).success, true);
  assert.deepEqual(SaveQuestion.parse({ saved: false }), { saved: false });
  assert.equal(SaveQuestion.safeParse({}).success, false);
});
