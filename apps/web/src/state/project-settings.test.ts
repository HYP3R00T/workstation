import assert from "node:assert/strict";
import { test } from "node:test";
import {
  openProjectSettings,
  preferencesAsked,
  projectSettingsTarget,
} from "./project-settings.ts";

test("going to a Preferences page leaves a project's settings", () => {
  openProjectSettings("garden");
  // Opening Preferences to show them names no page.
  preferencesAsked(undefined);
  assert.equal(projectSettingsTarget(), "garden");
  preferencesAsked("providers");
  assert.equal(projectSettingsTarget(), undefined);
});
