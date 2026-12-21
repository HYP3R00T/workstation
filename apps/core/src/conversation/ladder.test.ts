// The model ladder: start on the cheapest model the ledger trusts, keep the parent's without evidence, climb on failure.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { WorkItem, WorkOutcome } from "@workstation/protocol";
import { holds, nextRung, rungsOf, startingRung } from "./ladder.ts";

const NOW = 100 * 24 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

const row = (
  model: string,
  outcome: WorkOutcome,
  age = DAY,
  kind: WorkItem["kind"] = "bug",
): WorkItem =>
  ({
    id: `${model}-${outcome}-${age}`,
    title: "Fix it",
    owner: "worker",
    state: outcome === "failed" ? "failed" : "done",
    kind,
    model,
    outcome,
    createdAt: NOW - age,
    updatedAt: NOW - age,
  }) as WorkItem;

const rungs = rungsOf([
  { ref: "a/big", cost: 90 },
  { ref: "a/small", cost: 5 },
  { ref: "b/mid", cost: 20 },
]);

test("rungs are cheapest first", () => {
  assert.deepEqual(
    rungs.map((rung) => rung.ref),
    ["a/small", "b/mid", "a/big"],
  );
  assert.equal(nextRung(rungs, "a/small"), "b/mid");
  assert.equal(nextRung(rungs, "a/big"), undefined);
  assert.equal(nextRung(rungs, "c/unknown"), undefined);
});

test("a cheaper model needs evidence for the kind before a worker starts on it", () => {
  // No evidence: the parent's model.
  assert.equal(startingRung(rungs, [], "bug", "a/big", NOW), "a/big");
  // Two good bugs on the small one is not enough; three is.
  const two = [row("a/small", "good"), row("a/small", "ok")];
  assert.equal(startingRung(rungs, two, "bug", "a/big", NOW), "a/big");
  const three = [...two, row("a/small", "good")];
  assert.equal(startingRung(rungs, three, "bug", "a/big", NOW), "a/small");
  // Evidence for another kind, or older than 30 days, does not count.
  assert.equal(startingRung(rungs, three, "build", "a/big", NOW), "a/big");
  const old = three.map((item) => ({ ...item, updatedAt: NOW - 40 * DAY }));
  assert.equal(startingRung(rungs, old, "bug", "a/big", NOW), "a/big");
  // A redo or failure among few drops it under 80%, and the next cheapest that holds wins.
  const shaky = [...three, row("a/small", "redo", 2 * DAY)];
  assert.equal(holds(shaky, "bug", "a/small", NOW), false);
  const mid = [
    row("b/mid", "good"),
    row("b/mid", "good", 2 * DAY),
    row("b/mid", "ok", 3 * DAY),
  ];
  assert.equal(
    startingRung(rungs, [...shaky, ...mid], "bug", "a/big", NOW),
    "b/mid",
  );
  // Never down from a model that is already cheaper, nor from one off the ladder.
  assert.equal(startingRung(rungs, mid, "bug", "a/small", NOW), "a/small");
  assert.equal(startingRung(rungs, three, "bug", "c/other", NOW), "c/other");
});
