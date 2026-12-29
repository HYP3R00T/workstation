import assert from "node:assert/strict";
import type { ConversationInfo, QuestionInfo } from "@workstation/protocol";
import { test } from "vitest";
import { alertsFor, needsYou, seenOf, titleWith } from "./alerts.ts";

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

const question = (change: Partial<QuestionInfo>): QuestionInfo => ({
  key: "1:a",
  conversationId: 1,
  callId: "a",
  title: "Which database?",
  question: { title: "Which database?", kind: "text" },
  origin: { conversationId: 1, title: "Q", kind: "conversation" },
  state: "pending",
  askedAt: 0,
  ...change,
});

test("no alerts on the first look, whatever the states", () => {
  assert.deepEqual(
    alertsFor(undefined, {
      conversations: [conversation({ failure: "faulted" })],
      questions: [question({})],
    }),
    [],
  );
});

test("a failure, a stop and a finished answer each alert once, with what they say", () => {
  const before = seenOf({
    conversations: [
      conversation({ id: 1, busy: true }),
      conversation({ id: 2, busy: true, lastAnswer: { at: 1, text: "Old." } }),
      conversation({ id: 3, busy: true }),
    ],
  });
  const now = {
    conversations: [
      conversation({ id: 1, title: "F", failure: "model_error" }),
      conversation({
        id: 2,
        title: "D",
        lastAnswer: { at: 2, text: "Fixed." },
      }),
      conversation({ id: 3, title: "S", stopped: true }),
      conversation({ id: 4, title: "New", lastAnswer: { at: 2, text: "Hi." } }),
    ],
  };
  assert.deepEqual(
    alertsFor(before, now).map((alert) => [
      alert.conversation,
      alert.kind,
      alert.title,
      alert.body,
    ]),
    [
      [1, "failed", "F failed", "The provider sent no reason"],
      [2, "finished", "D finished", "Fixed."],
      [3, "stopped", "S stopped", "It was stopped before it finished."],
    ],
  );
  assert.deepEqual(alertsFor(seenOf(now), now), []);
});

test("an end tells nothing until Core has read the answer", () => {
  const busy = { conversations: [conversation({ busy: true })] };
  const idle = { conversations: [conversation({})] };
  const read = {
    conversations: [conversation({ lastAnswer: { at: 5, text: "Done." } })],
  };
  assert.deepEqual(alertsFor(seenOf(busy), idle), []);
  assert.equal(alertsFor(seenOf(idle), read)[0]?.body, "Done.");
});

test("a quiet answer tells nothing, and the one after it does", () => {
  const working = { conversations: [conversation({ busy: true })] };
  const handedOn = {
    conversations: [
      conversation({ lastAnswer: { at: 5, text: "Started.", quiet: true } }),
    ],
  };
  const done = {
    conversations: [conversation({ lastAnswer: { at: 9, text: "Built." } })],
  };
  assert.deepEqual(alertsFor(seenOf(working), handedOn), []);
  assert.deepEqual(
    alertsFor(seenOf(handedOn), done).map(({ kind, body }) => [kind, body]),
    [["finished", "Built."]],
  );
});

test("a question alerts with its own words, also while its asker works on", () => {
  const conversations = [conversation({ busy: true })];
  const before = seenOf({ conversations });
  const [alert, ...more] = alertsFor(before, {
    conversations,
    questions: [
      question({}),
      question({ key: "1:b", state: "saved" }),
      question({ key: "1:c", state: "resolved" }),
    ],
  });
  assert.deepEqual(more, []);
  assert.deepEqual(alert, {
    conversation: 1,
    kind: "question",
    question: "1:a",
    title: "Q asks",
    body: "Which database?",
  });
  const asked = { conversations, questions: [question({})] };
  assert.deepEqual(alertsFor(seenOf(asked), asked), []);
});

test("the tab title counts what waits on you or failed", () => {
  const all = [
    conversation({ id: 1, busy: true, waiting: true }),
    conversation({ id: 2, failure: "faulted" }),
    conversation({ id: 3, busy: true }),
  ];
  assert.equal(needsYou(all), 2);
  assert.equal(titleWith(2), "(2) Workstation");
  assert.equal(titleWith(0), "Workstation");
});
