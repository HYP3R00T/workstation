import assert from "node:assert/strict";
import { test } from "node:test";
import { findMentions } from "./mention-find.ts";

const none = new Set<string>();

test("a leading #name that names an agent is marked, nothing else", () => {
  const agents = new Set(["critic"]);
  assert.deepEqual(findMentions("#critic review this", none, agents), [
    { kind: "agent", start: 0, end: 7 },
  ]);
  assert.deepEqual(findMentions("  #critic.", none, agents), [
    { kind: "agent", start: 2, end: 9 },
  ]);
  assert.deepEqual(findMentions("see #critic", none, agents), []);
  assert.deepEqual(findMentions("#other review", none, agents), []);
  assert.deepEqual(findMentions("# Title", none, agents), []);
  assert.deepEqual(findMentions("#critic", none), []);
});
