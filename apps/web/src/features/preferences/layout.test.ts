// Settings pages keep one control width and one row shape: choices are drawn by SettingSelect inside a SettingsRow,
// never by a hand-sized select, and every page declares its width.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PREFERENCE_TABS } from "@workstation/protocol/settings";

const here = import.meta.dirname;
const FILES = [
  ...readdirSync(here).map((name) => join(here, name)),
  join(here, "../projects/ProjectSettings.tsx"),
].filter((path) => path.endsWith(".tsx"));

test("every Preferences page declares a width", () => {
  const declared = readFileSync(
    join(here, "../../components/settings/layout.tsx"),
    "utf8",
  );
  assert.deepEqual(
    PREFERENCE_TABS.filter(
      (tab) => !new RegExp(`\\b${tab.id}: "(narrow|wide)"`).test(declared),
    ).map((tab) => tab.id),
    [],
  );
});

test("settings pages use SettingSelect, not a select of their own size", () => {
  const offenders = FILES.filter((path) =>
    /<SelectTrigger/.test(readFileSync(path, "utf8")),
  ).map((path) => path.slice(here.length + 1));
  // The narrow-window category menu in the page header is not a setting.
  assert.deepEqual(
    offenders.filter((name) => name !== "PreferencesPage.tsx"),
    [],
  );
});

test("settings rows have no reset of their own", () => {
  const offenders = FILES.filter((path) =>
    /onReset|Reset to default/.test(readFileSync(path, "utf8")),
  ).map((path) => path.slice(here.length + 1));
  // Key bindings, and the text of a prompt or a tool's description, are not settings rows: each keeps a way back to
  // its default, because the default cannot be typed back from memory.
  assert.deepEqual(
    offenders.filter(
      (name) =>
        ![
          "KeyboardTab.tsx",
          "ShortcutRow.tsx",
          "InstructionsPage.tsx",
          "ToolDescriptions.tsx",
        ].includes(name),
    ),
    [],
  );
});
