import assert from "node:assert/strict";
import { test } from "vitest";
import { heardOfUpdate, startUpdating, updating } from "./updating.ts";

const later = () => Date.now() + 1000;

test("an update runs from the click, whatever was asked before says", async () => {
  let answer: (refused: string | undefined) => void = () => {};
  const before = Date.now();
  const started = startUpdating(
    () =>
      new Promise((done) => {
        answer = done;
      }),
  );
  assert.equal(updating.get(), true);
  // Read while the click was on its way, and one that was asked before Core knew of it.
  heardOfUpdate(false, later());
  assert.equal(updating.get(), true);
  answer(undefined);
  assert.equal(await started, undefined);
  heardOfUpdate(false, before);
  assert.equal(updating.get(), true);
  // It ended.
  heardOfUpdate(false, later());
  assert.equal(updating.get(), false);
});

test("a refusal takes it back, with the reason", async () => {
  assert.equal(await startUpdating(async () => "No."), "No.");
  assert.equal(updating.get(), false);
  heardOfUpdate(true, later());
  assert.equal(updating.get(), true);
  updating.set(false);
});
