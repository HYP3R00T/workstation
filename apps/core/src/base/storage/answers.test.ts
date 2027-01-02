// The rows of answers as they are read back: whose each token is.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { type AnswerRow, Answers } from "./answers.ts";

const usage = (totalTokens: number) => ({
  input: totalTokens,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens,
  cost: 0,
});

test("what an answer spent without a model is nobody's, and its parts add up to all of it", () => {
  const db = new DatabaseSync(":memory:");
  const answers = new Answers(db);
  const row = (spent: number, models: Record<string, number>): AnswerRow => ({
    at: 1,
    conversation: 1,
    role: "plain",
    model: "a/big",
    version: "source",
    outcome: "answered",
    spent: usage(spent),
    models: Object.fromEntries(
      Object.entries(models).map(([model, tokens]) => [model, usage(tokens)]),
    ),
    steps: 1,
    tools: {},
  });
  answers.add(row(100, { "a/big": 90 }));
  answers.add(row(90, { "a/big": 90 }));
  answers.add(row(50, {}));
  const big = (tokens: number) => ({ model: "a/big", account: "a?", tokens });
  assert.deepEqual(
    answers
      .between(0, 2)
      .sort((a, b) => a.id - b.id)
      .map(({ parts }) => parts),
    [[big(90), { model: "", account: "", tokens: 10 }], [big(90)], [big(50)]],
  );
  db.close();
});
