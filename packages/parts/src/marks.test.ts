import assert from "node:assert/strict";
import { test } from "node:test";
import { around, type Edit, startOfLines } from "./marks.ts";

const done = (text: string, { change, select }: Edit) => {
  const next =
    text.slice(0, change.from) + change.insert + text.slice(change.to);
  return `${next.slice(0, select.from)}[${next.slice(select.from, select.to)}]${next.slice(select.to)}`;
};

test("a mark goes around what is selected, and comes off again", () => {
  assert.equal(done("a word", around("**")("a word", 2, 6)), "a **[word]**");
  assert.equal(
    done("a **word**", around("**")("a **word**", 4, 8)),
    "a [word]",
  );
  assert.equal(done("", around("[", "](x)")("", 0, 0)), "[[]](x)");
});

test("lines get a start, another in its place, or none", () => {
  const list = startOfLines("- ");
  assert.equal(done("a\nb\nc", list("a\nb\nc", 0, 3)), "[- a\n- b]\nc");
  assert.equal(done("- a\n- b", list("- a\n- b", 0, 7)), "[a\nb]");
  assert.equal(done("## a", list("## a", 4, 4)), "- a[]");
  assert.equal(done("- a", startOfLines("- [ ] ")("- a", 3, 3)), "- [ ] a[]");
});
