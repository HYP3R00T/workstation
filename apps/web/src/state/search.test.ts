import assert from "node:assert/strict";
import { test } from "node:test";
import { snippetRuns } from "./search.ts";

test("a snippet is cut close to its first match, and its matches stand apart", () => {
  assert.deepEqual(snippetRuns("the «zebra» beds"), [
    ["the ", false],
    ["zebra", true],
    [" beds", false],
  ]);
  const [start, hit] = snippetRuns(
    "many words that stand well before the one we look for, the «zebra» beds",
  );
  assert.equal(start?.[0], "…one we look for, the ");
  assert.deepEqual(hit, ["zebra", true]);
});
