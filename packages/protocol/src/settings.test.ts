import assert from "node:assert/strict";
import { test } from "node:test";
import {
  choicesWith,
  settingDefinition,
  validSettingValue,
} from "./settings.ts";

function choice(key: string) {
  const setting = settingDefinition(key);
  assert.ok(setting?.type === "enum");
  return setting;
}

test("a number setting takes its options and any whole number in its range", () => {
  const at = choice("usage.switchAt");
  for (const value of ["90", "1", "63", "100"])
    assert.ok(validSettingValue(at, value), value);
  for (const value of ["0", "101", "62.5", "-5", "", "063", "x", 63])
    assert.ok(!validSettingValue(at, value), String(value));
  // An option outside the range stays valid, and a choice without a range takes nothing else.
  assert.ok(validSettingValue(choice("agent.maxTurns"), "0"));
  assert.ok(!validSettingValue(choice("logging.level"), "5"));
});

test("a number of one's own is listed among the options, in order", () => {
  const values = (key: string, value: string) =>
    choicesWith(choice(key), value).map((option) => option.value);
  assert.deepEqual(values("usage.switchAt", "63").slice(0, 3), [
    "50",
    "63",
    "75",
  ]);
  assert.deepEqual(values("agent.maxTurns", "300").slice(-2), ["250", "300"]);
  assert.deepEqual(values("agent.maxTurns", "5").slice(0, 3), ["0", "5", "10"]);
  assert.deepEqual(values("codemode.timeout", "7200").slice(-2), ["7200", "0"]);
  assert.equal(choicesWith(choice("usage.switchAt"), "63")[1]?.label, "63%");
  assert.equal(values("usage.switchAt", "90").length, 6);
});
