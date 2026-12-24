// Which model Core uses for its own small jobs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BackgroundChoice, smallModels } from "./background.ts";

const ALL = [
  "openai/gpt-6-luna",
  "openai/gpt-5.4-mini",
  "anthropic/claude-haiku-4-5",
  "anthropic/claude-haiku-5-5",
  "anthropic/claude-opus-5-5",
  "openrouter/anthropic/claude-haiku-9.9:batch",
];

test("a subscription's small model comes before a paid key's, and the picker's before the rest", () => {
  const none = () => false;
  const [LUNA, MINI, , HAIKU, OPUS] = ALL as [
    string,
    string,
    string,
    string,
    string,
  ];
  assert.deepEqual(smallModels(ALL, [], none), [HAIKU, LUNA, MINI]);
  assert.deepEqual(smallModels(ALL, [MINI], none), [MINI]);
  assert.deepEqual(
    smallModels(ALL, [HAIKU], (id) => id === "openai"),
    [LUNA, MINI],
  );
  assert.deepEqual(smallModels([OPUS], [], none), []);
});

test("learning uses the cheapest small one, and the background model when there is none", async () => {
  let refs = ALL;
  const choice = new BackgroundChoice({
    models: {
      getAvailable: async () =>
        refs.map((ref) => ({
          provider: ref.slice(0, ref.indexOf("/")),
          id: ref.slice(ref.indexOf("/") + 1),
          cost: { output: ref.includes("mini") ? 1 : 5 },
        })),
    } as never,
    setting: () => "",
    picker: () => [],
    isSubscription: async () => false,
    builtin: "echo",
    cheapest: true,
    otherwise: () => ({ missing: "none at all" }),
  });
  await choice.refresh();
  assert.equal(choice.info().using, "openai/gpt-5.4-mini");
  refs = ["anthropic/claude-opus-5-5"];
  await choice.refresh();
  assert.equal(choice.info().missing, "none at all");
});

test("a pick wins, one that is gone is named, and off means none", async () => {
  let setting = "";
  let refs = ALL;
  const choice = new BackgroundChoice({
    models: {
      getAvailable: async () =>
        refs.map((ref) => ({
          provider: ref.slice(0, ref.indexOf("/")),
          id: ref.slice(ref.indexOf("/") + 1),
          cost: { output: 5 },
        })),
    } as never,
    setting: () => setting,
    picker: () => ["anthropic/claude-opus-5-5"],
    isSubscription: async () => false,
    builtin: "echo",
  });
  await choice.refresh();
  assert.equal(choice.info().using, "anthropic/claude-haiku-5-5");
  setting = "openai/gpt-6-luna";
  assert.equal(choice.info().using, setting);
  setting = "openai/gone";
  assert.match(choice.info().missing ?? "", /openai\/gone is not available/);
  setting = "off";
  assert.match(choice.info().missing ?? "", /is off/);
  setting = "";
  refs = ["anthropic/claude-opus-5-5", "echo/echo"];
  await choice.refresh();
  assert.equal(choice.info().using, "anthropic/claude-opus-5-5");
  refs = ["echo/echo"];
  await choice.refresh();
  assert.match(choice.info().missing ?? "", /Needs an account/);
});
