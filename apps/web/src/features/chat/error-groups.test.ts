import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answeredAfter,
  classifyError,
  groupErrors,
  signature,
} from "./error-groups.ts";

const limit = (id: string) =>
  `429 {"error":{"code":429,"message":"Resource exhausted. Please try again later.","request_id":"req_${id}abcdef12"}}`;

test("a provider rate limit is summarised", () => {
  const info = classifyError(limit("1"));
  assert.equal(info.kind, "rate-limit");
  assert.equal(info.summary, "Provider rate-limited");
});

test("each other error says what it is in a few words", () => {
  assert.equal(classifyError("503 Service Unavailable").kind, "server");
  assert.equal(classifyError("401 Unauthorized").kind, "auth");
  assert.equal(
    classifyError('400: {"message":"Provider returned error","code":400}')
      .summary,
    "Provider returned error",
  );
  const other = classifyError("The model returned nothing\nmore detail");
  assert.equal(other.kind, "other");
  assert.equal(other.summary, "The model returned nothing");
});

test("errors that differ only in numbers and ids share a signature", () => {
  assert.equal(signature(limit("1")), signature(limit("2")));
  assert.notEqual(signature("429 rate limited"), signature("401 unauthorized"));
});

test("a run of the same error is one group with a count", () => {
  const groups = groupErrors([
    { id: 1, error: limit("1") },
    { id: 2, error: limit("2") },
    { id: 3, error: limit("3") },
    { id: 4, error: "401 Unauthorized" },
    { id: 5, error: limit("4") },
  ]);
  assert.deepEqual(
    groups.map((group) => [group.kind, group.count]),
    [
      ["rate-limit", 3],
      ["auth", 1],
      ["rate-limit", 1],
    ],
  );
  assert.equal(groups[0]?.lastId, 3);
  assert.equal(groups[0]?.text, limit("3"));
});

test("a group followed by an answer is history", () => {
  const items = [
    { id: 1, hasText: false, error: "429" },
    { id: 2, hasText: true, error: undefined },
  ];
  assert.equal(answeredAfter({ lastId: 1 }, items), true);
  assert.equal(answeredAfter({ lastId: 2 }, items), false);
  assert.equal(
    answeredAfter({ lastId: 1 }, [{ id: 2, hasText: true, error: "x" }]),
    false,
  );
});
