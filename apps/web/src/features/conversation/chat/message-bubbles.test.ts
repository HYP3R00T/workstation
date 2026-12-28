import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { isLong } from "./FoldedText.tsx";
import { UserMessage } from "./UserMessage.tsx";

const shown = (props: Parameters<typeof UserMessage>[0]) =>
  renderToStaticMarkup(createElement(UserMessage, props));

test("the actions stand under the bubble, so they take nothing of its width", () => {
  const action = createElement("button", { type: "button" }, "Edit");
  for (const text of ["A short message", "long".repeat(500)]) {
    const html = shown({ text, action, note: "Sending…" });
    assert.ok(html.includes(text));
    const bubble = html.indexOf('data-slot="bubble"');
    const footer = html.indexOf('data-slot="message-footer"');
    assert.ok(bubble !== -1 && bubble < footer);
    for (const part of [">Edit</button>", 'aria-label="Copy"', "Sending…"])
      assert.ok(html.indexOf(part) > footer, part);
  }
});

test("only the beginning of a message is never copied or saved as if it were all", () => {
  const html = shown({ text: "The beginning", onMore: () => undefined });
  assert.ok(!html.includes('aria-label="Copy"'));
  assert.ok(!html.includes('aria-label="Save as a prompt"'));
});

test("a text folds only when that hides more than two lines", () => {
  const line = 24.375;
  // Heights come rounded to a pixel.
  for (const lines of [1, 8, 10])
    assert.equal(isLong(Math.round(lines * line), line), false, `${lines}`);
  for (const lines of [11, 40])
    assert.equal(isLong(Math.round(lines * line), line), true, `${lines}`);
});
