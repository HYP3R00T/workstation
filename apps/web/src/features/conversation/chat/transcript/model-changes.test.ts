import assert from "node:assert/strict";
import type { Item } from "@workstation/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { turns } from "@/features/conversation/chat/steps/work-groups.ts";
import { ModelLine } from "./ModelLine.tsx";
import { modelChanges } from "./model-changes.ts";

const A = { provider: "claude-code", modelId: "a" };
const B = { provider: "openai", modelId: "b" };
const text = { text: "text", length: 4, truncated: false };
const ask = (id: number): Item => ({ id, kind: "user", text });
const answer = (id: number, model: typeof A, error?: string): Item => ({
  id,
  kind: "assistant",
  stopReason: error === undefined ? "stop" : "error",
  blocks: [{ type: "text", text }],
  model,
  ...(error === undefined ? {} : { error }),
});
const lines = (items: Item[], chosen = A) =>
  modelChanges(turns(items), chosen).map(({ index, to }) => [
    index,
    to.modelId,
  ]);

test("a line stands before the message that another model answers", () => {
  const there = [ask(1), answer(2, A), ask(3), answer(4, B)];
  assert.deepEqual(lines(there, B), [[2, "b"]]);
  assert.deepEqual(lines([...there, ask(5), answer(6, A)]), [
    [2, "b"],
    [4, "a"],
  ]);
});

test("a model just picked stands at the end, and goes when the one before is picked again", () => {
  const items = [ask(1), answer(2, A)];
  assert.deepEqual(lines(items, B), [[2, "b"]]);
  assert.deepEqual(lines(items, A), []);
  // Sent, and not answered yet: the line is where it will stay.
  assert.deepEqual(lines([...items, ask(3)], B), [[2, "b"]]);
});

test("nothing is said before the first answer, or for an attempt that failed", () => {
  assert.deepEqual(lines([], B), []);
  assert.deepEqual(lines([ask(1)], B), []);
  const failed = [ask(1), answer(2, A), ask(3), answer(4, B, "Down.")];
  assert.deepEqual(lines(failed, A), []);
  assert.deepEqual(lines(failed, B), [[2, "b"]]);
  assert.deepEqual(lines([...failed, answer(5, A)], A), []);
});

test("the line names the model, also for a screen reader", () => {
  const html = renderToStaticMarkup(
    createElement(ModelLine, {
      change: { index: 2, from: A, to: B },
      name: "Model B",
      providerName: "OpenAI",
    }),
  );
  assert.match(html, /role="separator" aria-label="From here on: Model B"/);
  assert.match(html, />Model B</);
});
