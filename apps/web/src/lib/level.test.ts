import assert from "node:assert/strict";
import { test } from "vitest";
import { levelOf } from "./level.ts";

test("a level begins at its own number", () => {
  assert.deepEqual(
    [0, 69.9, 70, 81.9, 82, 91.9, 92, 100].map(levelOf),
    [0, 0, 1, 1, 2, 2, 3, 3],
  );
});
