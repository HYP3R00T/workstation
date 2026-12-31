import assert from "node:assert/strict";
import type {
  ConversationInfo,
  TaskInfo,
  Workspace,
} from "@workstation/protocol";
import { test } from "vitest";
import { presenceOf } from "./coordinator-mood.ts";

const now = new Date("2026-12-25T18:00:00").getTime();
const HOUR = 3_600_000;

const workspace = (
  own: Partial<ConversationInfo>,
  rest: Partial<Workspace> = {},
) =>
  ({
    coordinator: 1,
    conversations: [{ id: 1, busy: false, updatedAt: now - HOUR, ...own }],
    ...rest,
  }) as unknown as Workspace;
const task = (change: Partial<TaskInfo>) =>
  ({
    id: 5,
    kind: "pi.generation",
    status: "waiting",
    conversationId: 1,
    background: false,
    stopping: false,
    conversations: [],
    ...change,
  }) as TaskInfo;
const of = (
  space: Workspace,
  visit: number | undefined = now - HOUR,
  unread = false,
) => presenceOf(space, { unread: new Set(unread ? [1] : []), visit, now });

test("it is awake within a day of a visit and asleep after, and says how long", () => {
  assert.equal(of(workspace({})).mood, "calm");
  assert.deepEqual(of(workspace({}), now - 25 * HOUR), {
    mood: "asleep",
    line: "Asleep for a day",
  });
  assert.equal(of(workspace({}), now - 80 * HOUR).line, "Asleep for 3 days");
});

test("without a visit in this browser, its last message counts", () => {
  const space = (updatedAt: number) => workspace({ updatedAt });
  const mood = (updatedAt: number) =>
    presenceOf(space(updatedAt), { unread: new Set(), visit: undefined, now })
      .mood;
  assert.equal(mood(now - HOUR), "calm");
  assert.equal(mood(now - 30 * HOUR), "asleep");
});

test("news keeps it awake, however long ago the visit was", () => {
  const long = now - 90 * HOUR;
  assert.equal(
    of(workspace({ busy: true, waiting: true }), long).mood,
    "asking",
  );
  assert.equal(of(workspace({ failure: "model_error" }), long).mood, "failed");
  assert.equal(of(workspace({}), long, true).mood, "pleased");
});

test("a question it asked for a worker, and work it handed out, show while it is free", () => {
  const asked = { conversationId: 1, detached: true, state: "pending" };
  assert.equal(
    of(workspace({}, { questions: [asked] } as never)).mood,
    "asking",
  );
  assert.equal(
    of(workspace({ helpers: [{ id: "a", title: "Look", since: 1 }] })).line,
    "Working",
  );
});

test("at work it says the step, and each step is another one", () => {
  const at = (phase: string, more: TaskInfo[] = []) =>
    of(workspace({ busy: true }, { tasks: [task({ phase }), ...more] }));
  assert.equal(at("request").line, "Writing");
  assert.equal(at("tools").line, "Using tools");
  assert.notEqual(at("request").step, at("tools").step);
  // Another conversation's work, and its own in the background, are not its answer.
  const others = [
    task({ id: 8, conversationId: 2 }),
    task({ id: 9, kind: "workstation.command", background: true }),
  ];
  assert.deepEqual(at("tools", others), at("tools"));
});
