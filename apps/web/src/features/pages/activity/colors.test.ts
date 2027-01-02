import assert from "node:assert/strict";
import { test } from "vitest";
import { COLORS, colorOf, coloured, GRAY } from "./colors.ts";

const layers = (keys: string) =>
  [...keys].map((key, index) => ({ key, tokens: 100 - index }));

test("each keeps its colour, and a filter takes none away", () => {
  const first = coloured({}, "project", layers("abcdefg"), true);
  assert.equal(colorOf(first, "project", "a"), COLORS[0]);
  assert.equal(colorOf(first, "project", "e"), COLORS[4]);
  assert.equal(colorOf(first, "project", "f"), GRAY);
  // Others are bigger now, and a filter shows one alone.
  assert.equal(coloured(first, "project", layers("edcba"), true), first);
  assert.equal(coloured(first, "project", layers("g"), false), first);
  // Another kind has all colours again.
  const models = coloured(first, "model", layers("a"), false);
  assert.equal(colorOf(models, "model", "a"), COLORS[0]);
  // One that is not among the biggest of a whole period gives its colour to one that is.
  const later = coloured(first, "project", layers("gabde"), true);
  assert.equal(colorOf(later, "project", "g"), COLORS[2]);
  assert.equal(colorOf(later, "project", "c"), GRAY);
  assert.equal(colorOf(later, "project", "a"), COLORS[0]);
});

test("what is not known is gray", () => {
  const some = coloured(
    {},
    "account",
    [
      { key: "claude-code?", tokens: 9 },
      { key: "", tokens: 8 },
      ...layers("a"),
    ],
    true,
  );
  assert.deepEqual(some, { "account a": 0 });
});
