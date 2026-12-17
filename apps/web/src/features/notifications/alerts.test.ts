import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConversationInfo } from "@workstation/protocol";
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

test("no alerts on the first look, whatever the states", () => {
  assert.deepEqual(
    alertsFor(undefined, [conversation({ busy: true, waiting: true })]),
    [],
  );
});

test("a question, a failure and a finished answer each alert once", () => {
  const before = seenOf([
    conversation({ id: 1, busy: true }),
    conversation({ id: 2, busy: true }),
    conversation({ id: 3, busy: true }),
    conversation({ id: 4, busy: true, waiting: true }),
  ]);
  const now = [
    conversation({ id: 1, title: "Q", busy: true, waiting: true }),
    conversation({ id: 2, title: "F", failure: "model_error" }),
    conversation({ id: 3, title: "D" }),
    conversation({ id: 4, title: "Still", busy: true, waiting: true }),
    conversation({ id: 5, title: "New", busy: true, waiting: true }),
  ];
  assert.deepEqual(
    alertsFor(before, now).map((alert) => [alert.id, alert.kind, alert.body]),
    [
      [1, "waiting", "Waiting for your answer."],
      [2, "failed", "Failed: the model returned an error"],
      [3, "finished", "Finished."],
    ],
  );
  assert.deepEqual(alertsFor(seenOf(now), now), []);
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
