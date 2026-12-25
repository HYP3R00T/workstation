import assert from "node:assert/strict";
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { shownTalks, talkName, talksOf } from "./talks.ts";

const talk = (id: number, more: Partial<ConversationInfo> = {}) => ({
  id,
  title: `Talk ${id}`,
  updatedAt: id,
  ...more,
});
const career = { sectionId: "career" };
const workspace = {
  coordinator: 1,
  profile: { name: "Athena" },
  projects: [
    { id: "p", studio: "career", coordinator: 2 },
    { id: "q", coordinator: 3 },
  ],
  sections: [
    { id: "career", projectId: "p" },
    { id: "other", projectId: "q" },
  ],
  conversations: [
    talk(1),
    talk(2, { coordinatorOf: "p", ...career }),
    talk(3, { coordinatorOf: "q", sectionId: "other" }),
    ...[10, 11, 12, 13, 14, 15].map((id) => talk(id, career)),
    talk(16, { workerOf: 2 }),
    talk(17, { ...career, pinned: true }),
    talk(20, { sectionId: "other" }),
    talk(21),
    talk(22, { ...career, archived: true }),
    talk(23, { ...career, sideOf: 10 }),
    talk(24, { ...career, workerOf: 16 }),
  ],
} as unknown as Workspace;
const studio = { id: "career", name: "Career" };
const ids = (items: { id: number }[]) => items.map((item) => item.id);

test("a studio's menu has its coordinator, Athena and only its project's conversations, the last used first", () => {
  const talks = talksOf(workspace, studio, 2, 2);
  assert.deepEqual(talks.first, [
    { id: 2, name: "Career coordinator" },
    { id: 1, name: "Athena" },
  ]);
  assert.deepEqual(ids(talks.conversations), [17, 16, 15, 14, 13, 12, 11, 10]);
});

test("a conversation from elsewhere is there while it is open", () => {
  assert.deepEqual(ids(talksOf(workspace, studio, 2, 20).first), [2, 1, 20]);
  assert.deepEqual(ids(talksOf(workspace, studio, 2, 10).first), [2, 1]);
});

test("five show, and the open one, until View more", () => {
  const talks = talksOf(workspace, studio, 2, 10);
  const { conversations } = talks;
  assert.deepEqual(
    ids(shownTalks(conversations, false, 2)),
    [17, 16, 15, 14, 13],
  );
  assert.deepEqual(
    ids(shownTalks(conversations, false, 10)),
    [17, 16, 15, 14, 13, 10],
  );
  assert.equal(shownTalks(conversations, true, 2).length, 8);
  assert.equal(talkName(talks, 10), "Talk 10");
  assert.equal(talkName(talks, 2), "Career coordinator");
});
