import assert from "node:assert/strict";
import { test } from "vitest";
import {
  choose,
  clearFilters,
  filters,
  narrowed,
  queryOf,
  showToday,
} from "./filters.ts";
import { comparison, curve, endOf } from "./words.ts";

test("a period is compared only with what is known", () => {
  assert.equal(comparison("week", 82, 100), "18% less than the 7 days before");
  assert.equal(
    comparison("month", 150, 100),
    "50% more than the 30 days before",
  );
  assert.equal(comparison("week", 100, 100), "As much as the 7 days before");
  assert.equal(comparison("today", 5, 749_000), "A usual day is 749K");
  assert.equal(comparison("week", 5, undefined), undefined);
  assert.equal(comparison("all", 5, 10), undefined);
});

test("the line goes through its points and stays level where they turn", () => {
  assert.equal(curve([]), "");
  assert.equal(
    curve([
      [0, 10],
      [30, 0],
      [60, 10],
    ]),
    "M0 10C10 10 20 0 30 0C40 0 50 10 60 10",
  );
});

test("filters become Core's query, and tokens of today clear them", () => {
  choose({ project: "p1", failed: true, q: " lint " });
  choose({ part: { from: 1, to: 2, label: "Today" } });
  assert.equal(
    queryOf(filters.get(), { count: 5 }),
    "period=week&project=p1&from=1&to=2&failed=1&q=lint&count=5",
  );
  // Other words leave the day that was picked.
  choose({ q: "" });
  assert.equal(filters.get().part, undefined);
  assert.equal(narrowed(filters.get()), true);
  clearFilters();
  assert.equal(narrowed(filters.get()), false);
  choose({ by: "lead" });
  showToday();
  assert.equal(queryOf(filters.get()), "period=today");
});

test("a yes from before the record is not claimed, and one that let a hook run is no yes to what it did", () => {
  const hook = {
    id: 1,
    at: 1,
    kind: "ran",
    who: "Hook tidy",
    text: "",
    outcome: "done",
  } as const;
  assert.equal(endOf({ ...hook, yes: {} }), "");
  assert.equal(
    endOf({ ...hook, times: 2, yes: { at: 1, text: "Run it" } }),
    "2 times, allowed by you",
  );
  assert.equal(endOf({ ...hook, kind: "yes" }), "you said yes");
});
