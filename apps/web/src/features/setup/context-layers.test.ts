import assert from "node:assert/strict";
import { test } from "node:test";
import { layersOf } from "./context-layers.ts";

test("each fill runs to the running total, so the later ones lie over the earlier", () => {
  assert.deepEqual(
    layersOf(
      [{ tokens: 10 }, { tokens: 20 }, { tokens: 0 }, { tokens: 30 }],
      100,
    ),
    [0.1, 0.3, 0.3, 0.6],
  );
});

test("a total past the window stops at the edge, and an empty window is empty", () => {
  assert.deepEqual(layersOf([{ tokens: 80 }, { tokens: 80 }], 100), [0.8, 1]);
  assert.deepEqual(layersOf([{ tokens: 5 }], 0), [0]);
});
