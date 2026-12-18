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
