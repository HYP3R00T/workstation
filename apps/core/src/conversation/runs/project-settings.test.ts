// A project's own compaction choices sit between the machine's and a conversation's own: the most specific wins,
// field by field.
import assert from "node:assert/strict";
import { test } from "vitest";
import { compactionFor } from "../workspace/workspace.ts";

test("nothing set: the machine's settings stand", () => {
  assert.deepEqual(compactionFor(undefined, {}), {});
});

test("a project's choices apply to its conversations", () => {
  assert.deepEqual(
    compactionFor(
      { autoCompaction: false, compaction: { reserveTokens: 20000 } },
      {},
    ),
    { enabled: false, reserveTokens: 20000 },
  );
});

test("a conversation's own win, field by field", () => {
  assert.deepEqual(
    compactionFor(
      {
        autoCompaction: false,
        compaction: { reserveTokens: 20000, keepRecentTokens: 8000 },
      },
      { autoCompaction: true, compaction: { reserveTokens: 30000 } },
    ),
    { enabled: true, reserveTokens: 30000, keepRecentTokens: 8000 },
  );
});
