import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canOverlap,
  holds,
  parseWhen,
  specificity,
  WhenSyntaxError,
} from "./when.ts";

const context = {
  focus: "chatInput",
  paletteOpen: false,
  studio: "video",
  "video.timelineFocus": true,
  count: 2,
};

test("a key alone is true when its value is truthy", () => {
  assert.equal(holds("video.timelineFocus", context), true);
  assert.equal(holds("paletteOpen", context), false);
  assert.equal(holds("missing", context), false);
  assert.equal(holds(undefined, context), true);
  assert.equal(holds("", context), true);
});

test("compares with == and !=, and combines with ! && ||", () => {
  assert.equal(holds("focus == 'chatInput'", context), true);
  assert.equal(holds('focus == "list"', context), false);
  assert.equal(holds("focus != 'list'", context), true);
  assert.equal(holds("count == 2", context), true);
  assert.equal(holds("!paletteOpen && studio == 'video'", context), true);
  assert.equal(holds("paletteOpen || studio == 'video'", context), true);
  assert.equal(holds("!(paletteOpen || studio == 'video')", context), false);
});

test("&& binds tighter than ||", () => {
  assert.equal(holds("true || false && false", {}), true);
  assert.equal(holds("(true || false) && false", {}), false);
});

test("reports where a clause is wrong", () => {
  assert.throws(() => parseWhen("focus =="), WhenSyntaxError);
  assert.throws(() => parseWhen("focus == 'x"), /Unclosed string/);
  assert.throws(() => parseWhen("a && (b"), /Expected "\)"/);
  assert.throws(() => parseWhen("a b"), /Unexpected text/);
  assert.throws(() => parseWhen("a $ b"), /Unexpected "\$" at 3/);
});

test("specificity counts the top-level && parts", () => {
  assert.equal(specificity(undefined), 0);
  assert.equal(specificity("a"), 1);
  assert.equal(specificity("a && b == 'x' && !c"), 3);
  assert.equal(specificity("a || b"), 1);
});

test("canOverlap is false only for clauses that exclude each other", () => {
  assert.equal(canOverlap(undefined, "a"), true);
  assert.equal(canOverlap("a", "!a"), false);
  assert.equal(canOverlap("focus == 'x'", "focus == 'y'"), false);
  assert.equal(canOverlap("focus == 'x'", "focus == 'x' && b"), true);
  assert.equal(canOverlap("!studio", "studio == 'video'"), false);
  assert.equal(canOverlap("a || b", "!a"), true);
});
