import assert from "node:assert/strict";
import { test } from "node:test";
import { ago, agoPhrase } from "./ago.ts";

test("a moment ago is just now, never now ago", () => {
  const now = 10 * 60 * 60_000;
  assert.equal(ago(now - 5_000, now), "now");
  assert.equal(agoPhrase(now - 5_000, now), "just now");
  assert.equal(agoPhrase(now - 5 * 60_000, now), "5m ago");
  assert.equal(agoPhrase(now - 2 * 60 * 60_000, now), "2h ago");
});
