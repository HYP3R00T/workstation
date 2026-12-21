import assert from "node:assert/strict";
import { test } from "node:test";
import { connectedOnly } from "./picker.ts";

test("the picker keeps only models of connected providers, in order", () => {
  assert.deepEqual(
    connectedOnly(
      ["openai/a", "nvidia/b", "anthropic/c", "bad", 3, "openai/d"],
      new Set(["openai", "anthropic"]),
    ),
    ["openai/a", "anthropic/c", "openai/d"],
  );
});
