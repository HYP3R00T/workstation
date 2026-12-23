import assert from "node:assert/strict";
import { test } from "node:test";
import { greetingText, lookFrom } from "./home.ts";
import { layoutWithout } from "./old-hidden.ts";

test("the scene and greeting fall back to the sand and the question", () => {
  const look = lookFrom({ scene: "moon", greeting: 3, name: "Rajesh" });
  assert.equal(look.scene, "sand");
  assert.equal(look.greeting, "question");
  assert.equal(look.clock, true);
  assert.equal(lookFrom({ scene: "coast" }).scene, "coast");
});

test("the greeting uses the nickname, and reads without it when there is none", () => {
  const home = lookFrom(undefined);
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

test("cards hidden in the browser are off Home's first layout in Core, and an untouched Home stays as it starts", () => {
  const off = (hidden: string[]) =>
    layoutWithout(JSON.stringify({ hidden }))?.map((item) => item.widget);
  assert.equal(layoutWithout(null), undefined);
  assert.equal(layoutWithout("{"), undefined);
  assert.equal(off(["app/results"]), undefined);
  assert.deepEqual(off(["results", "git", "app/studios", "pulls"]), [
    "own/working",
    "own/usage",
    "own/projects",
    "own/issues",
    "own/schedules",
  ]);
  assert.equal(off([])?.at(-1), "own/results");
});
