import assert from "node:assert/strict";
import { test } from "vitest";
import { type Listed, settledIn, withListed } from "./notice-list.ts";

const item = (id: string, change: Partial<Listed> = {}): Listed => ({
  ...{ id, title: id, text: "", at: 0, opens: { conversation: 1 } },
  ...change,
});

test("a newer one of the same thing takes the place of the older, on top", () => {
  const list = withListed([item("a"), item("b")], item("b", { text: "new" }));
  assert.deepEqual(
    list.map(({ id, text }) => [id, text]),
    [
      ["b", "new"],
      ["a", ""],
    ],
  );
});

test("the list keeps the newest fifty", () => {
  let list: readonly Listed[] = [];
  for (let at = 0; at < 60; at++) list = withListed(list, item(`${at}`));
  assert.equal(list.length, 50);
  assert.equal(list[0]?.id, "59");
});

test("one goes when its question is answered, its conversation is gone or it is looked at", () => {
  const all = [
    item("answered", { question: "1:a" }),
    item("asked", { question: "1:b" }),
    item("gone", { opens: { conversation: 9 } }),
    item("open", { opens: { conversation: 2 } }),
    item("restart", { opens: "restart" }),
  ];
  assert.deepEqual(
    settledIn(all, {
      questions: new Set(["1:b"]),
      conversations: new Set([1, 2]),
      looksAt: [2, undefined],
    }),
    ["answered", "gone", "open"],
  );
});
