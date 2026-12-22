import assert from "node:assert/strict";
import { test } from "node:test";
import { book } from "./days.ts";

test("the first look only sets the baseline", () => {
  const next = book({ days: {} }, { tokens: 500, cost: 1 }, "2026-12-17");
  assert.deepEqual(next.days, {});
  assert.equal(next.since, "2026-12-17");
});

test("growth is booked to the day it happened", () => {
  let stored = book({ days: {} }, { tokens: 500, cost: 1 }, "2026-12-17");
  stored = book(stored, { tokens: 700, cost: 1.5 }, "2026-12-17");
  stored = book(stored, { tokens: 1000, cost: 2 }, "2026-12-18");
  assert.deepEqual(stored.days, {
    "2026-12-17": { tokens: 200, cost: 0.5 },
    "2026-12-18": { tokens: 300, cost: 0.5 },
  });
});

test("a total that shrank starts over from it", () => {
  let stored = book({ days: {} }, { tokens: 500, cost: 1 }, "2026-12-17");
  stored = book(stored, { tokens: 100, cost: 0.2 }, "2026-12-17");
  stored = book(stored, { tokens: 150, cost: 0.3 }, "2026-12-17");
  assert.equal(stored.days["2026-12-17"]?.tokens, 50);
});

test("growth is split by model once a look has the split", () => {
  const usage = (totalTokens: number) => ({
    input: totalTokens,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens,
    cost: 0,
  });
  let stored = book(
    { days: {}, last: { tokens: 100, cost: 0 } },
    { tokens: 150, cost: 0, models: { "a/x": usage(150) } },
    "2026-12-17",
  );
  assert.equal(stored.days["2026-12-17"]?.models, undefined);
  stored = book(
    stored,
    { tokens: 250, cost: 0, models: { "a/x": usage(170), "b/y": usage(80) } },
    "2026-12-17",
  );
  assert.equal(stored.days["2026-12-17"]?.tokens, 150);
  assert.equal(stored.days["2026-12-17"]?.models?.["a/x"]?.totalTokens, 20);
  assert.equal(stored.days["2026-12-17"]?.models?.["b/y"]?.totalTokens, 80);
});
