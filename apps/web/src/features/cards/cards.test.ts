import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "@workstation/protocol";
import { cardAnswers, cardFrom } from "./card.ts";
import { isNumeric, numberIn, sorted } from "./sort.ts";

test("numbers sort as numbers, text as people read it, empty cells last", () => {
  assert.equal(numberIn("$1,200.50"), 1200.5);
  assert.equal(numberIn("45%"), 45);
  assert.equal(numberIn("-3 ms"), -3);
  assert.equal(numberIn("2026-12-22"), undefined);
  assert.equal(numberIn("v2"), undefined);
  const rows = [
    ["file10", "9"],
    ["file2", ""],
    ["file1", "1,000"],
  ];
  assert.equal(isNumeric(rows, 1), true);
  assert.equal(isNumeric(rows, 0), false);
  const names = (list: readonly (readonly (string | number)[])[]) =>
    list.map((row) => row[0]);
  assert.deepEqual(names(sorted(rows, { column: 0, down: false })), [
    "file1",
    "file2",
    "file10",
  ]);
  assert.deepEqual(names(sorted(rows, { column: 1, down: true })), [
    "file1",
    "file10",
    "file2",
  ]);
  assert.equal(sorted(rows, undefined), rows);
});

test("a card is read from its call, and its answer from the message that has it", () => {
  assert.equal(cardFrom({ text: "{", truncated: false, length: 1 }), undefined);
  const items = [
    {
      kind: "user",
      id: 1,
      text: { text: "A", truncated: false, length: 1 },
      card: { callId: "c1", title: "Pick", chosen: ["a"] },
    },
  ] as Item[];
  const answers = cardAnswers(items, [
    { attachments: { card: { callId: "c2", title: "", chosen: [] } } },
    {},
  ]);
  assert.deepEqual(
    [...answers],
    [
      ["c1", ["a"]],
      ["c2", []],
    ],
  );
});
