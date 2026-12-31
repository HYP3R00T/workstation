import assert from "node:assert/strict";
import {
  type AskQuestion,
  type GitHubItem,
  type InboxItem,
  isForHome,
  type QuestionInfo,
  type Workspace,
} from "@workstation/protocol";
import { test } from "vitest";
import type { Entry } from "@/features/pages/inbox/inbox-entries.ts";
import { inOrder, lineOf, needsOf, quickAnswers } from "./needs.ts";

const NOW = 1_000_000_000;
const space = {
  coordinator: 1,
  projects: [{ id: "garden", name: "Garden", coordinator: 8 }],
  sections: [],
  conversations: [
    { id: 1, title: "Athena" },
    { id: 8, title: "Lead", coordinatorOf: "garden" },
  ],
} as unknown as Workspace;

const entry = (kind: Entry["kind"], conversationId: number): Entry => ({
  key: `${kind}${conversationId}`,
  conversationId,
  title: "Lead",
  from: "Garden",
  line: "Failed: out of seeds",
  at: NOW,
  kind,
  unread: true,
});

const pull = (over: Partial<GitHubItem>): GitHubItem => ({
  number: 7,
  title: "Water less",
  repository: "me/garden",
  url: "https://github.com/me/garden/pull/7",
  updatedAt: NOW,
  projectId: "garden",
  ...over,
});

const asked = (question: Partial<AskQuestion>): QuestionInfo =>
  ({
    state: "pending",
    question: { title: "Which bed?", kind: "single", ...question },
  }) as QuestionInfo;

test("a question comes before a pull request, and both before a result", () => {
  const needs = needsOf(space, {
    needs: [entry("question", 8)],
    results: [entry("report", 8)],
    pulls: [pull({ checks: "passing" })],
    now: NOW,
  });
  assert.deepEqual(
    needs.map(({ key }) => key),
    ["question8", "pull:https://github.com/me/garden/pull/7", "report8"],
  );
  assert.equal(lineOf(needs[0]).line, "Start with Garden");
  assert.equal(lineOf(undefined).line, "Nothing needs you now");
});

test("of what arrived, Home has what came to Athena or a Lead, and what asks or stopped", () => {
  const shown = (
    kind: InboxItem["kind"],
    conversationId: number,
    outcome?: InboxItem["outcome"],
  ) => isForHome({ kind, conversationId, outcome }, space);
  assert.equal(shown("schedule", 1), true);
  assert.equal(shown("studio", 8), true);
  assert.equal(shown("schedule", 20), false);
  // A worker's report lands with its Lead, and is still the worker's.
  assert.equal(shown("worker_report", 8, "answered"), false);
  assert.equal(shown("worker_report", 8, "questions"), true);
  assert.equal(shown("worker_report", 8, "stopped"), true);
});

test("a pull request waits for the person only once its checks are over, in a project of theirs", () => {
  const labels = (item: GitHubItem) =>
    needsOf(space, { needs: [], results: [], pulls: [item], now: NOW }).map(
      ({ action }) => action?.label,
    );
  assert.deepEqual(labels(pull({ checks: "passing" })), ["Review it"]);
  assert.deepEqual(labels(pull({ checks: "failing" })), ["Fix it"]);
  assert.deepEqual(labels(pull({ review: "changes" })), ["Look at it"]);
  assert.deepEqual(labels(pull({ checks: "pending" })), []);
  assert.deepEqual(labels(pull({ draft: true })), []);
  assert.deepEqual(labels(pull({ projectId: "gone" })), []);
});

test("one press answers a plain choice, and never one that gives something away or needs reading", () => {
  const options = [{ id: "a", label: "The sunny one" }];
  assert.equal(quickAnswers(asked({ options }))?.options.length, 1);
  assert.equal(quickAnswers(asked({ kind: "confirm" }))?.options.length, 2);
  assert.equal(quickAnswers(asked({ options, cardOnly: true })), undefined);
  assert.equal(quickAnswers(asked({ options, revision: "2" })), undefined);
  assert.equal(
    quickAnswers(asked({ options, message: "a".repeat(500) })),
    undefined,
  );
  assert.equal(
    quickAnswers(
      asked({ options: [{ id: "a", label: "Yes", effect: "approve" }] }),
    ),
    undefined,
  );
  assert.equal(quickAnswers(asked({ kind: "text" })), undefined);
});

test("the daily brief orders what it knew, and its words count while that comes first", () => {
  const needs = needsOf(space, {
    needs: [entry("question", 9), entry("question", 8)],
    results: [entry("report", 8)],
    pulls: [],
    now: NOW,
  });
  const brief = {
    at: NOW,
    order: ["report8", "question8"],
    start: { key: "report8", line: "Start with the report", why: "It is due." },
    suggestions: [],
  };
  const keys = needs.map(({ key }) => key);
  const ordered = inOrder(needs, brief);
  // The new question keeps its place.
  assert.equal(ordered[keys.indexOf("question9")]?.key, "question9");
  assert.deepEqual(
    ordered.map(({ key }) => key).filter((key) => key !== "question9"),
    ["report8", "question8"],
  );
  const known = ordered.filter(({ key }) => key !== "question9");
  assert.equal(lineOf(known[0], brief).line, "Start with the report");
  assert.notEqual(lineOf(known[1], brief).line, "Start with the report");
  assert.equal(lineOf(undefined, brief).line, "Nothing needs you now");
});
