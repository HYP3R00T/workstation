import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BUILTIN_THEMES,
  checkTheme,
  findTheme,
  PALETTE_KEYS,
  themeTokens,
} from "./themes.ts";

test("every built-in theme is complete and would pass as a custom one", () => {
  const ids = new Set<string>();
  for (const theme of BUILTIN_THEMES) {
    assert.ok(!ids.has(theme.id), `duplicate ${theme.id}`);
    ids.add(theme.id);
    const checked = checkTheme({ ...theme, id: `custom-${theme.id}` });
    assert.equal(typeof checked, "object", `${theme.id}: ${String(checked)}`);
    assert.equal(Object.keys(theme.palette).length, PALETTE_KEYS.length);
    assert.equal(themeTokens(theme).background, theme.palette.base);
  }
  assert.ok(BUILTIN_THEMES.filter((t) => t.mode === "light").length >= 2);
  assert.ok(BUILTIN_THEMES.filter((t) => t.mode === "dark").length >= 2);
});

test("checkTheme names what is wrong", () => {
  const good = {
    id: "custom-mine",
    name: " Mine ",
    mode: "dark",
    palette: { ...BUILTIN_THEMES[1]?.palette, accent: "#ABCDEF" },
    radius: 0.5,
  };
  const checked = checkTheme(good);
  assert.ok(typeof checked === "object");
  assert.equal(checked.name, "Mine");
  assert.equal(checked.palette.accent, "#abcdef");
  assert.match(String(checkTheme({ ...good, id: "mine" })), /custom-/);
  assert.match(
    String(checkTheme({ ...good, palette: { ...good.palette, text: "red" } })),
    /text/,
  );
  assert.match(String(checkTheme({ ...good, mode: "dim" })), /mode/);
  assert.match(String(checkTheme({ ...good, radius: 9 })), /radius/);
});

test("findTheme falls back to the default for the mode", () => {
  assert.equal(findTheme("nord", "dark", []).id, "nord");
  assert.equal(findTheme("nord", "light", []).id, "workstation-light");
  assert.equal(findTheme("gone", "dark", []).id, "workstation-dark");
});

test("a list of custom themes must be valid and not repeat", async () => {
  const { settingDefinition, validSettingValue } = await import(
    "./settings.ts"
  );
  const setting = settingDefinition("appearance.customThemes");
  assert.ok(setting);
  const mine = { ...BUILTIN_THEMES[1], id: "custom-mine" };
  assert.equal(validSettingValue(setting, [mine]), true);
  assert.equal(validSettingValue(setting, [mine, mine]), false);
  assert.equal(
    validSettingValue(setting, [
      { ...mine, palette: { ...mine.palette, text: "white" } },
    ]),
    false,
  );
});
