import assert from "node:assert/strict";
import { test } from "node:test";
import { titleOf } from "./workspace.ts";

test("a project's Lead made as its coordinator reads as Lead; its own name and other titles stay", () => {
  const lead = { coordinatorOf: "p1" };
  assert.equal(titleOf({ ...lead, title: "Coordinator" }), "Lead");
  assert.equal(titleOf({ ...lead, title: "Mira" }), "Mira");
  assert.equal(titleOf({ title: "Coordinator" }), "Coordinator");
});
