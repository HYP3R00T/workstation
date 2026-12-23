import assert from "node:assert/strict";
import { test } from "node:test";
import { dictionariesFor } from "./dictionaries.ts";

const there = ["de", "de-DE", "en-GB", "en-US", "hi", "pt-BR"];

test("takes the computer's languages in their order", () => {
  assert.deepEqual(dictionariesFor(["en-GB", "hi-IN"], there), ["en-GB", "hi"]);
  assert.deepEqual(dictionariesFor(["pt-PT", "de-AT"], there), ["pt-BR", "de"]);
});

test("names each once, and English when there is none", () => {
  assert.deepEqual(dictionariesFor(["de-AT", "de-CH"], there), ["de"]);
  assert.deepEqual(dictionariesFor(["bn-IN"], there), ["en-US"]);
  assert.deepEqual(dictionariesFor([], there), ["en-US"]);
});
