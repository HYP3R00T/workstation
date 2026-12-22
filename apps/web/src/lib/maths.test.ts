import assert from "node:assert/strict";
import { test } from "node:test";
import { withMaths } from "./maths.ts";

test("maths is found however a model writes it", () => {
  assert.equal(withMaths("So \\(a^2\\) and $b_1$."), "So $$a^2$$ and $$b_1$$.");
  assert.equal(withMaths("\\[ x = 1 \\]"), "$$\nx = 1\n$$");
  assert.equal(withMaths("$$x = 1$$"), "$$\nx = 1\n$$");
  assert.equal(withMaths("$$\nx = 1\n$$"), "$$\nx = 1\n$$");
  assert.equal(
    withMaths("- first\n\n  \\[\n  x\n  \\]"),
    "- first\n\n  $$\n  x\n  $$",
  );
});

test("prices, variables and code are not maths", () => {
  for (const text of [
    "It costs $5 now and $10 later.",
    "Between $5-$10, or $5.",
    "Set $HOME and $PATH, then $HOME/$USER.",
    "Run `echo $a$` and\n\n```sh\necho \\(x\\) $b$\n```",
    "```sh\necho $b$",
    "No dollars.",
  ])
    assert.equal(withMaths(text), undefined, text);
});
