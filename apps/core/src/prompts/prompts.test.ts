import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PromptTexts } from "./registry.ts";

describe("named texts", () => {
  test("variables are filled in, and unknown ones stay as written", () => {
    const texts = new PromptTexts();
    const text = texts.defaultOf("title.prompt");
    assert.equal(texts.text("title.prompt", { unused: "x" }), text);
    assert.equal(texts.text("subagent.preface", { task: "x" }), "");
  });

  test("a text with no variables comes back as it is", () => {
    const texts = new PromptTexts();
    assert.equal(texts.text("title.prompt"), texts.defaultOf("title.prompt"));
  });
});
