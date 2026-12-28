import assert from "node:assert/strict";
import {
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import { test } from "vitest";
import { inApp, worded } from "./window-words.ts";

test("a browser keeps the words as they are written", () => {
  assert.equal(worded("Sign out of this browser"), "Sign out of this browser");
});

test("the app speaks of itself, and of its window for a tab", () => {
  assert.equal(inApp("Sign out of this browser"), "Sign out of this app");
  assert.equal(inApp("Count in the tab title"), "Count in the window title");
});

test("no setting about the client speaks of a browser or a tab in the app", () => {
  for (const setting of SETTINGS as readonly SettingDefinition[])
    if (setting.place === "client")
      assert.doesNotMatch(
        inApp(`${setting.title} ${setting.description}`),
        /\b(browser|tab)\b/i,
        setting.key,
      );
});
