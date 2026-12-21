import assert from "node:assert/strict";
import { test } from "node:test";
import { connectedOnly, starterModels, startingChoice } from "./picker.ts";

test("the picker keeps only models of connected providers, in order", () => {
  assert.deepEqual(
    connectedOnly(
      ["openai/a", "nvidia/b", "anthropic/c", "bad", 3, "openai/d"],
      new Set(["openai", "anthropic"]),
    ),
    ["openai/a", "anthropic/c", "openai/d"],
  );
});

test("a new provider's starter models are each family's newest, never a dated snapshot", () => {
  assert.deepEqual(
    starterModels("anthropic", [
      "claude-haiku-4-5",
      "claude-haiku-4-5-20251001",
      "claude-opus-4-8",
      "claude-opus-5-5",
      "claude-opus-5",
      "claude-sonnet-5-5",
      "claude-fable-5-2",
    ]),
    [
      "anthropic/claude-fable-5-2",
      "anthropic/claude-opus-5-5",
      "anthropic/claude-sonnet-5-5",
      "anthropic/claude-haiku-4-5",
    ],
  );
  assert.deepEqual(
    starterModels("openai", [
      "gpt-6-sol",
      "gpt-6.2-sol",
      "gpt-6.2-sol-healthcare",
      "gpt-6-luna",
      "gpt-6.2-astra",
      "gpt-6.1-terra",
      "gpt-6-cyber",
    ]),
    [
      "openai/gpt-6.2-astra",
      "openai/gpt-6.2-sol",
      "openai/gpt-6.1-terra",
      "openai/gpt-6-luna",
    ],
  );
  assert.deepEqual(starterModels("nobody", ["a", "b"]), []);
});

test("a first sign-in starts on Terra or Sonnet at low effort", () => {
  assert.deepEqual(
    startingChoice("openai-codex", [
      "gpt-6.2-sol",
      "gpt-6-terra",
      "gpt-6.1-terra",
    ]),
    { modelId: "gpt-6.1-terra", thinking: "low", answerLength: "low" },
  );
  assert.deepEqual(
    startingChoice("anthropic", [
      "claude-sonnet-5",
      "claude-sonnet-5-5",
      "claude-opus-5-5",
    ]),
    { modelId: "claude-sonnet-5-5", thinking: "low" },
  );
  assert.equal(startingChoice("google", ["gemini-pro-latest"]), undefined);
});
