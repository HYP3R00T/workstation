import assert from "node:assert/strict";
import type { Item, Live, ServerEvent } from "@workstation/protocol";
import { test } from "vitest";
import { type Chat, changed, withOlder } from "./chat";

const text = (words: string) => ({
  text: words,
  truncated: false,
  length: words.length,
});
const mine = (id: number): Item => ({
  kind: "user",
  id,
  text: text(`message ${id}`),
});
const busy: Live = {
  busy: true,
  generation: { id: "g1", attempt: 1 },
  tools: [],
  queued: [],
};
const snapshot = (ids: number[], before?: number): ServerEvent => ({
  type: "snapshot",
  protocol: 1,
  conversationId: 7,
  page: { items: ids.map(mine), ...(before === undefined ? {} : { before }) },
  live: busy,
});
const after = (chat: Chat | undefined, event: ServerEvent): Chat => {
  const next = changed(chat, event);
  if (next === undefined || next === "lost") assert.fail(String(next));
  return next;
};
const ids = (chat: Chat) => chat.items.map((item) => item.id);

test("older messages stay when a new line's snapshot joins them", () => {
  const first = after(undefined, snapshot([5, 6], 5));
  const older = withOlder(first, { items: [3, 4].map(mine), before: 3 });
  assert.deepEqual(ids(older), [3, 4, 5, 6]);
  const joined = after(older, snapshot([6, 7], 6));
  assert.deepEqual(ids(joined), [3, 4, 5, 6, 7]);
  assert.equal(joined.before, 3);
});

test("they go when there is a gap between", () => {
  const first = after(undefined, snapshot([5, 6], 5));
  const next = after(first, snapshot([20, 21], 20));
  assert.deepEqual(ids(next), [20, 21]);
  assert.equal(next.before, 20);
});

test("the answer being written grows, and a missing part is noticed", () => {
  const part = (offset: number, words: string): ServerEvent => ({
    type: "text",
    text: { generation: "g1", offset, text: words },
  });
  const chat = after(undefined, snapshot([5]));
  const one = after(chat, part(0, "Hello"));
  const two = after(one, part(5, " there"));
  assert.equal(two.text?.text, "Hello there");
  assert.equal(changed(two, part(20, "!")), "lost");
  assert.equal(after(two, part(0, "Anew")).text?.text, "Anew");
  const { generation: _, ...done } = busy;
  assert.equal(after(two, { type: "live", live: done }).text, undefined);
});
