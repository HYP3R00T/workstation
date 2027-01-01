import assert from "node:assert/strict";
import type { Item, ProviderState } from "@workstation/protocol";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { turns } from "@/features/conversation/chat/steps/work-groups.ts";
import { useModelLines } from "./ModelLine.tsx";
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

const PROVIDERS = {
  providers: [
    { id: "claude-code", name: "Claude Code" },
    { id: "openai", name: "OpenAI" },
  ],
} as unknown as ProviderState;

/** The line at the end, as the page draws it for these two models. */
function AtTheEnd({ from, to }: { from: typeof A; to: typeof A }) {
  return useModelLines(turns([ask(1), answer(2, from)]), to, PROVIDERS)(2);
}
const drawn = (from: typeof A, to: typeof A) =>
  renderToStaticMarkup(createElement(AtTheEnd, { from, to }));

test("the line names the model before and the new one, also for a screen reader", () => {
  const html = drawn(A, B);
  assert.match(html, /role="separator" aria-label="Changed from a to b"/);
  // No longer known, a model goes by the id that is stored.
  assert.match(html, />a<\/span>[\s\S]*<svg[\s\S]*>b<\/span>/);
});

test("the same model from elsewhere is told apart by the providers", () => {
  assert.match(
    drawn(A, { provider: "openai", modelId: "a" }),
    /"Changed from a, Claude Code to a, OpenAI"/,
  );
});
