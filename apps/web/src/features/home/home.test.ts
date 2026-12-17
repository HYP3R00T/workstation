import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutFrom } from "./home.ts";

test("a stored Home layout keeps its order, drops unknown cards and adds new ones", () => {
  const layout = layoutFrom({
    order: ["projects", "gone", "needs", "needs"],
    hidden: ["inbox", "gone"],
  });
  assert.deepEqual(layout.order, [
    "projects",
    "needs",
    "working",
    "results",
    "inbox",
    "schedules",
  ]);
  assert.deepEqual(layout.hidden, ["inbox"]);
  assert.deepEqual(layoutFrom(undefined).hidden, []);
});
