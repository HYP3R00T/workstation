import assert from "node:assert/strict";
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { ATHENA } from "@/state/window/tab-moves.ts";
import { spaceState } from "./space-state.ts";

const LEAD = 2;
const WORKER = 3;
const OWN = 4;

/** Athena (1), and a project with its Lead, a worker of the Lead and a conversation of the owner's. */
const workspace = (
  changes: Record<number, Partial<ConversationInfo>>,
  rest: Partial<Workspace> = {},
) =>
  ({
    coordinator: 1,
    projects: [{ id: "p1", coordinator: LEAD }],
    sections: [{ id: "s1", projectId: "p1" }],
    conversations: [
      { id: 1 },
      { id: LEAD, coordinatorOf: "p1" },
      { id: WORKER, workerOf: LEAD },
      { id: OWN, sectionId: "s1" },
    ].map((item) => ({
      busy: false,
      updatedAt: 0,
      ...item,
      ...changes[item.id],
    })),
    ...rest,
  }) as unknown as Workspace;

const dot = (space: Workspace, unread: number[] = [], key = "p1") =>
  spaceState(space, key, new Set(unread)).dot;

const working = { busy: true };
const waiting = { busy: true, waiting: true };

test("a project works while its Lead or any conversation in it does", () => {
  assert.equal(dot(workspace({})), undefined);
  for (const id of [LEAD, WORKER, OWN])
    assert.equal(dot(workspace({ [id]: working })), "working");
  const helpers = [{ id: "a", title: "Look", since: 1 }];
  assert.equal(dot(workspace({ [OWN]: { helpers } })), "working");
  assert.equal(dot(workspace({ 1: working })), undefined);
});

test("it needs the owner when anything in it waits, also while the rest works", () => {
  for (const id of [LEAD, WORKER, OWN])
    assert.equal(
      dot(workspace({ 1: working, [LEAD]: working, [id]: waiting })),
      "waiting",
    );
  // Asked by the Lead for a worker, without waiting itself; one set aside for later does not count.
  const asked = (state: string) =>
    workspace({ [LEAD]: working }, {
      questions: [{ conversationId: LEAD, detached: true, state }],
    } as never);
  assert.equal(dot(asked("pending")), "waiting");
  assert.equal(dot(asked("saved")), "working");
  assert.equal(
    dot(workspace({ [OWN]: { ...waiting, parked: true } })),
    undefined,
  );
});

test("what finished and was not opened counts for the Lead and Athena alone", () => {
  assert.equal(dot(workspace({}), [WORKER, OWN]), undefined);
  assert.equal(dot(workspace({}), [LEAD]), "new");
  assert.equal(dot(workspace({ [OWN]: working }), [LEAD]), "new");
  assert.equal(dot(workspace({}), [1], ATHENA), "new");
});

test("a failure shows on its tab and on Home, and never hides work in the list", () => {
  const state = spaceState(
    workspace({ [OWN]: { failure: "model_error" }, [WORKER]: working }),
    "p1",
    new Set(),
  );
  assert.equal(state.status, "failed");
  assert.equal(state.dot, "working");
});
