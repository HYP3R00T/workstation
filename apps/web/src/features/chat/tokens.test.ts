import assert from "node:assert/strict";
import { test } from "node:test";
import { findTokens, type TokenContext } from "./tokens.ts";

const context: TokenContext = {
  skills: new Set(["humanizer"]),
  agents: new Set(["critic"]),
};
const labels = (text: string, ctx = context) =>
  findTokens(text, ctx).map((token) => [token.kind, token.label]);

test("mentions become tokens with the sign left out of the label", () => {
  assert.deepEqual(labels("#critic use $humanizer on @src/ and @a.md"), [
    ["agent", "critic"],
    ["skill", "humanizer"],
    ["folder", "src/"],
    ["file", "a.md"],
  ]);
  assert.deepEqual(labels('@"my dir/a b.md"'), [["file", "my dir/a b.md"]]);
  assert.deepEqual(labels("costs $5"), []);
});

test("a token says how many characters at its ends are not shown", () => {
  const [path] = findTokens('@"my dir/"', context);
  assert.deepEqual([path?.prefix, path?.suffix, path?.atomic], [2, 1, false]);
});

test("GitHub links get a readable label and the GitHub icon", () => {
  const cases: [string, string][] = [
    ["https://github.com/HYP3R00T/workstation", "HYP3R00T/workstation"],
    ["https://github.com/HYP3R00T/workstation/issues/12", "workstation #12"],
    ["https://github.com/a/b/pull/7", "b #7"],
    ["https://github.com/a/b/blob/main/src/x.ts", "b/src/x.ts"],
    ["https://github.com/a/b/commit/0123456789abcdef", "b@0123456"],
  ];
  for (const [url, label] of cases) {
    const [token] = findTokens(`see ${url} now`, context);
    assert.equal(token?.label, label);
    assert.equal(token?.icon, "github");
    assert.equal(token?.atomic, true);
    assert.equal(token?.href, url);
  }
});

test("other links get the link icon, and trailing punctuation is left out", () => {
  const [token] = findTokens("read https://example.com/docs/page.", context);
  assert.equal(token?.icon, "link");
  assert.equal(token?.label, "example.com/docs/page");
  assert.equal(token?.end, "read https://example.com/docs/page".length);
});

test("a link being typed is not a token yet, and a path inside a link is not one", () => {
  const text = "x https://github.com/a/b";
  assert.deepEqual(labels(text, { ...context, hold: text.length }), []);
  assert.equal(findTokens(text, context).length, 1);
  assert.deepEqual(labels("https://x.com/@user ok"), [["link", "x.com/@user"]]);
});
