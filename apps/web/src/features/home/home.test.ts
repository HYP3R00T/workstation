import assert from "node:assert/strict";
import { test } from "node:test";
import { homeRows, layoutFrom } from "./home.ts";

test("a stored Home layout drops unknown cards and hides Latest results by default", () => {
  assert.deepEqual(layoutFrom({ hidden: ["inbox", "gone", "inbox"] }).hidden, [
    "inbox",
  ]);
  assert.deepEqual(layoutFrom(undefined).hidden, ["results"]);
});

test("Home's rows keep their places and close up around a hidden card", () => {
  assert.deepEqual(homeRows(["results"]), [
    [["working"], ["usage", "projects"]],
    [["git"], ["pulls"], ["issues"]],
    [["studios"], ["machine"]],
    [["inbox"], ["schedules"]],
  ]);
  // Hiding Issues leaves Git activity and Pull requests sharing their row.
  assert.deepEqual(homeRows(["issues"])[1], [["git"], ["pulls"]]);
  // Without Working now, Usage and Projects sit side by side.
  assert.deepEqual(homeRows(["working"])[0], [["usage"], ["projects"]]);
  // A row with every card hidden goes.
  assert.equal(homeRows(["inbox", "schedules", "results"]).length, 3);
});

test("the scene and greeting fall back to the city and the question", () => {
  const layout = layoutFrom({ scene: "moon", greeting: 3, name: "Rajesh" });
  assert.equal(layout.scene, "city");
  assert.equal(layout.greeting, "question");
  assert.equal(layout.name, "Rajesh");
  assert.equal(layoutFrom({ scene: "coast" }).scene, "coast");
});
