import assert from "node:assert/strict";
import type { Item, Page, Workspace } from "@workstation/protocol";
import { test } from "vitest";
import { EMPTY_LIVE, reducer } from "./conversation-state.ts";

type State = Parameters<typeof reducer>[0];

const item = (id: number) =>
  ({ id, kind: "user", text: `${id}` }) as unknown as Item;
const page: Page = { items: [item(3), item(4)], before: 3 };
const empty: State = {
  status: "live",
  conversationId: undefined,
  workspace: {
    conversations: [
      { id: 7, busy: false },
      { id: 8, busy: true },
    ],
  } as unknown as Workspace,
  items: new Map(),
  before: undefined,
  loadingOlder: false,
  live: EMPTY_LIVE,
  text: undefined,
  outbox: [],
  providers: undefined,
  preferences: undefined,
  cache: new Map(),
};
const open = (requested: number, ahead?: Page) =>
  reducer(empty, { type: "switch", requested, keepStatus: true, ahead });

test("a conversation read ahead opens with its messages, and one that works says so", () => {
  const opened = open(7, page);
  assert.equal(opened.conversationId, 7);
  assert.deepEqual([...opened.items.keys()], [3, 4]);
  assert.equal(opened.live.busy, false);
  assert.equal(open(8, page).live.busy, true);
  assert.equal(open(7).conversationId, undefined);
});

test("a snapshot with nothing new keeps the messages as they are, and a newer one adds to them", () => {
  const opened = open(7, page);
  const snapshot = (items: Item[]) =>
    reducer(opened, {
      type: "snapshot",
      conversationId: 7,
      page: { items, before: 3 },
      live: EMPTY_LIVE,
      text: undefined,
    });
  assert.equal(snapshot(page.items).items, opened.items);
  assert.deepEqual([...snapshot([item(4), item(5)]).items.keys()], [3, 4, 5]);
});

test("an answer that is known learns when its work ended, and keeps the text that was loaded", () => {
  const known = {
    kind: "assistant" as const,
    id: 1,
    stopReason: "toolUse",
    blocks: [],
    workStartedAt: 10,
  };
  const start: State = {
    ...empty,
    items: new Map([[1, known as unknown as Item]]),
  };
  const told = reducer(start, {
    type: "finished",
    items: [
      { id: 1, at: 50 },
      { id: 9, at: 60 },
    ],
  });
  assert.deepEqual(
    [...told.items.values()],
    [{ ...known, workFinishedAt: 50 }],
  );
  const again = reducer(start, {
    type: "items",
    items: [
      { ...known, stopReason: "stop", workFinishedAt: 50 } as unknown as Item,
    ],
  });
  assert.deepEqual(
    [...again.items.values()],
    [{ ...known, workFinishedAt: 50 }],
  );
});
