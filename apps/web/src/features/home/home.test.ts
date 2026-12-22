import assert from "node:assert/strict";
import { test } from "node:test";
import { greetingText, homeRows, layoutFrom } from "./home.ts";

test("a stored Home layout drops unknown cards and hides Latest results by default", () => {
  assert.deepEqual(layoutFrom({ hidden: ["git", "gone", "git"] }).hidden, [
    "git",
  ]);
  // Cards Home no longer has.
  assert.deepEqual(
    layoutFrom({ hidden: ["inbox", "machine", "studios"] }).hidden,
    ["studios"],
  );
  assert.deepEqual(layoutFrom(undefined).hidden, ["results"]);
});

test("Home's rows keep their places and close up around a hidden card", () => {
  assert.deepEqual(homeRows(["results"]), [
    [["working"], ["usage", "projects"]],
    [["git"], ["pulls"], ["issues"]],
    [["studios"], ["schedules"]],
  ]);
  // Hiding Issues leaves Git activity and Pull requests sharing their row.
  assert.deepEqual(homeRows(["issues"])[1], [["git"], ["pulls"]]);
  // Without Working now, Usage and Projects sit side by side.
  assert.deepEqual(homeRows(["working"])[0], [["usage"], ["projects"]]);
  // A row with every card hidden goes.
  assert.equal(homeRows(["studios", "schedules", "results"]).length, 2);
});

test("the scene and greeting fall back to the sand and the question", () => {
  const layout = layoutFrom({ scene: "moon", greeting: 3, name: "Rajesh" });
  assert.equal(layout.scene, "sand");
  assert.equal(layout.greeting, "question");
  assert.equal(layout.clock, true);
  assert.equal(layoutFrom({ scene: "coast" }).scene, "coast");
});

test("the greeting uses the nickname, and reads without it when there is none", () => {
  const home = layoutFrom(undefined);
  assert.equal(
    greetingText(home, "Raj", "Athena"),
    "What should we work on, Raj?",
  );
  assert.equal(greetingText(home, " ", "Athena"), "What should we work on?");
  assert.equal(
    greetingText({ ...home, greeting: "athena" }, "Raj", "Athena"),
    "Athena is here, Raj. What's next?",
  );
  const own = {
    ...home,
    greeting: "own" as const,
    words: "Hey {name}, ready?",
  };
  assert.equal(greetingText(own, "Raj", "Athena"), "Hey Raj, ready?");
  assert.equal(greetingText(own, undefined, "Athena"), "Hey, ready?");
  assert.equal(
    greetingText({ ...own, words: "" }, undefined, "Athena"),
    "Good to see you.",
  );
  assert.equal(
    greetingText({ ...home, greeting: "none" }, "Raj", "Athena"),
    undefined,
  );
});
