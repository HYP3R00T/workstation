import assert from "node:assert/strict";
import { test } from "node:test";
import { answeredAfter, groupErrors, signature } from "./error-groups.ts";

const limit = (id: string) =>
  `429 {"error":{"code":429,"message":"Resource exhausted. Please try again later.","request_id":"req_${id}abcdef12"}}`;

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
      ["busy", 3],
      ["sign-in", 1],
      ["busy", 1],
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
