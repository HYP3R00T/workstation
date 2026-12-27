import assert from "node:assert/strict";
import type { AskQuestion } from "@workstation/protocol";
import { test } from "vitest";
import { answerFrom, empty } from "./answer";

const single: AskQuestion = {
  title: "Which?",
  kind: "single",
  options: [{ id: "a", label: "A" }],
};

test("nothing is sent before something is chosen", () => {
  assert.equal(answerFrom(single, empty(single)), undefined);
  const confirm: AskQuestion = { title: "Sure?", kind: "confirm" };
  assert.equal(answerFrom(confirm, empty(confirm)), undefined);
  assert.equal(answerFrom(confirm, { ...empty(confirm), yes: false }), false);
});

test("an answer of one's own goes before a choice, and beside several", () => {
  const filled = { ...empty(single), picked: ["a"], other: " mine " };
  assert.equal(answerFrom(single, filled), "mine");
  assert.deepEqual(answerFrom({ ...single, kind: "multi" }, filled), [
    "a",
    "mine",
  ]);
});

test("a form needs all but what may stay empty", () => {
  const form: AskQuestion = {
    title: "Details",
    kind: "form",
    fields: [
      { id: "name", label: "Name", kind: "text" },
      { id: "age", label: "Age", kind: "number", optional: true },
    ],
  };
  const filled = empty(form);
  assert.equal(answerFrom(form, filled), undefined);
  assert.deepEqual(answerFrom(form, { ...filled, form: { name: "Kim" } }), {
    name: "Kim",
  });
  assert.equal(
    answerFrom(form, { ...filled, form: { name: "Kim", age: Number.NaN } }),
    undefined,
  );
});
