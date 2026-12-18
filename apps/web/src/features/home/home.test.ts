import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutFrom } from "./home.ts";

test("a stored Home layout keeps its order, drops unknown cards and adds new ones", () => {
  const layout = layoutFrom({
    order: ["projects", "gone", "working", "working"],
    hidden: ["inbox", "gone"],
  });
  // A missing card goes after the card it follows by default.
  assert.deepEqual(layout.order, [
    "projects",
    "git",
    "pulls",
    "issues",
    "machine",
    "studios",
    "inbox",
    "schedules",
    "results",
    "working",
    "usage",
  ]);
  // A layout stored before the git cards existed gets them after Projects.
  assert.deepEqual(
    layoutFrom({
      order: ["working", "usage", "projects", "studios", "machine", "inbox"],
    }).order.slice(0, 7),
    ["working", "usage", "projects", "git", "pulls", "issues", "studios"],
  );
  assert.deepEqual(layout.hidden, ["inbox"]);
  assert.deepEqual(layoutFrom(undefined).hidden, ["results"]);
});

test("the scene and greeting fall back to the city and the question", () => {
  const layout = layoutFrom({ scene: "moon", greeting: 3, name: "Rajesh" });
  assert.equal(layout.scene, "city");
  assert.equal(layout.greeting, "question");
  assert.equal(layout.name, "Rajesh");
  assert.equal(layoutFrom({ scene: "coast" }).scene, "coast");
});
