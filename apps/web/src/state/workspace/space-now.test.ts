import assert from "node:assert/strict";
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { spaceNow } from "./space-now.ts";
import { spaceState } from "./space-state.ts";

const DAY = 24 * 60 * 60_000;
const NOW = 100 * DAY;

/** What a project with its Lead (2), a worker of the Lead (3) and a conversation (4) says. */
const said = (
  changes: Record<number, Partial<ConversationInfo>>,
  questions: object[] = [],
) => {
  const workspace = {
    coordinator: 1,
    projects: [{ id: "p1", coordinator: 2 }],
    sections: [{ id: "s1", projectId: "p1" }],
    conversations: [
      { id: 2, title: "Lead", coordinatorOf: "p1" },
      { id: 3, title: "Photos", workerOf: 2 },
      { id: 4, title: "Prices", sectionId: "s1" },
    ].map((item) => ({
      busy: false,
      updatedAt: NOW - item.id,
      ...item,
      ...changes[item.id],
    })),
    questions,
  } as unknown as Workspace;
  return spaceNow(workspace, "p1", spaceState(workspace, "p1", new Set()), NOW);
};

test("what waits for the person comes first, in the question's words", () => {
  const waits = { 3: { busy: true, waiting: true }, 4: { busy: true } };
  assert.deepEqual(said(waits), { kind: "asks", text: "Needs you" });
  const question = { conversationId: 3, state: "pending", title: "Which one?" };
  assert.deepEqual(said(waits, [question]), {
    kind: "asks",
    text: "Which one?",
  });
});

test("then what goes on, of a helper rather than of its Lead", () => {
  const busy = (busySince: number) => ({ busy: true, busySince });
  assert.deepEqual(said({ 2: busy(9), 3: busy(5) }), {
    kind: "works",
    text: "Working",
    id: 3,
  });
  const helpers = [{ id: "a", title: "Look around", since: 1 }];
  assert.deepEqual(said({ 4: { helpers } }), {
    kind: "works",
    text: "Look around",
    id: undefined,
  });
});

test("at rest it says what last came of it, or for how long it is quiet", () => {
  const answered = (at: number, text: string, nothing = false) => ({
    lastAnswer: { at, text, ...(nothing ? { nothing } : {}) },
  });
  assert.equal(
    said({
      2: answered(5, "All set."),
      3: answered(3, "Nine are done."),
      4: answered(9, "Nothing new.", true),
    })?.text,
    "All set.",
  );
  assert.equal(said({})?.text, "Photos");
  const old = { updatedAt: NOW - 6 * DAY };
  assert.equal(said({ 2: old, 3: old, 4: old })?.text, "Quiet for 6 days");
});
