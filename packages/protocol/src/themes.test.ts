import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ACCENTS,
  BUILTIN_THEMES,
  checkTheme,
  contrast,
  findTheme,
  PALETTE_KEYS,
  TEXT_CONTRAST,
  themeTokens,
  UI_CONTRAST,
  withAccent,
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

test("an accent takes a shade that suits each theme, readable on its background", async () => {
  const { ACCENTS, validAccent, withAccent, BUILTIN_THEMES, themeTokens } =
    await import("./themes.ts");
  const byId = (id: string) => {
    const found = BUILTIN_THEMES.find((theme) => theme.id === id);
    assert.ok(found !== undefined);
    return found;
  };
  const nord = byId("nord");
  assert.equal(withAccent(nord, "theme"), nord);
  // A theme with a grey accent takes the accent's own shade for its mode.
  const blue = ACCENTS.find((accent) => accent.id === "blue");
  assert.equal(
    withAccent(byId("workstation-light"), "blue").palette.accent,
    blue?.light,
  );
  // Elsewhere the shade follows the theme, so the same choice differs per theme.
  const shades = new Set(
    BUILTIN_THEMES.map((theme) => withAccent(theme, "blue").palette.accent),
  );
  // The grey-accent themes (Workstation Light and Dark, Daylight, Midnight) share the accent's own shade per mode.
  assert.ok(shades.size >= BUILTIN_THEMES.length - 3);
  for (const theme of BUILTIN_THEMES) {
    for (const choice of ["blue", "amber", "#ff00aa", "#111111"]) {
      const tokens = themeTokens(withAccent(theme, choice));
      assert.ok(
        contrastOf(tokens.primary as string, theme.palette.base) >= 3,
        `${choice} on ${theme.id}`,
      );
      assert.ok(
        contrastOf(
          tokens.primary as string,
          tokens["primary-foreground"] as string,
        ) >= 4.5,
        `text on ${choice} on ${theme.id}`,
      );
    }
  }
  for (const good of ["theme", "teal", "#12abef"]) {
    assert.equal(validAccent(good), true);
  }
  for (const bad of ["", "purple", "#fff", "red; x", 3, null]) {
    assert.equal(validAccent(bad), false);
  }
});

test("every theme has status colours, and an older custom theme gets them", () => {
  for (const theme of BUILTIN_THEMES) {
    assert.match(theme.palette.success, /^#[0-9a-f]{6}$/);
    assert.match(theme.palette.warning, /^#[0-9a-f]{6}$/);
  }
  const {
    success: _s,
    warning: _w,
    ...older
  } = BUILTIN_THEMES[0]?.palette ?? {};
  const checked = checkTheme({
    id: "custom-old",
    name: "Old",
    mode: "dark",
    palette: older,
  });
  assert.equal(typeof checked, "object");
  assert.equal(
    (checked as { palette: { success: string } }).palette.success,
    "#4ade80",
  );
});

function contrastOf(a: string, b: string): number {
  const lum = (color: string) => {
    const [r, g, b2] = [1, 3, 5].map((at) => {
      const v = Number.parseInt(color.slice(at, at + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

test("every built-in theme meets WCAG AA, with every accent", () => {
  // Text 4.5:1 on what it sits on; the accent and status colours 3:1 (warnings and errors are text, so 4.5:1).
  const pairs: [string, string, number][] = [
    ["foreground", "background", TEXT_CONTRAST],
    ["foreground", "sidebar", TEXT_CONTRAST],
    ["foreground", "muted", TEXT_CONTRAST],
    ["muted-foreground", "background", TEXT_CONTRAST],
    ["muted-foreground", "sidebar", TEXT_CONTRAST],
    ["muted-foreground", "muted", TEXT_CONTRAST],
    ["primary-foreground", "primary", TEXT_CONTRAST],
    ["destructive", "background", TEXT_CONTRAST],
    ["warning", "background", TEXT_CONTRAST],
    ["primary", "background", UI_CONTRAST],
    ["ring", "background", UI_CONTRAST],
    ["success", "background", UI_CONTRAST],
    ["info", "background", UI_CONTRAST],
  ];
  const failures: string[] = [];
  for (const base of BUILTIN_THEMES)
    for (const choice of ["theme", ...ACCENTS.map((accent) => accent.id)]) {
      const tokens = themeTokens(withAccent(base, choice));
      for (const [fg, bg, ratio] of pairs) {
        const value = contrast(tokens[fg] ?? "", tokens[bg] ?? "");
        if (value < ratio)
          failures.push(
            `${base.id}/${choice}: ${fg} on ${bg} ${value.toFixed(2)} < ${ratio}`,
          );
      }
    }
  assert.deepEqual(failures, []);
});

test("every theme has six chart colours that show on its surfaces and differ from each other", () => {
  for (const theme of BUILTIN_THEMES) {
    const tokens = themeTokens(theme);
    const colors = [1, 2, 3, 4, 5, 6].map(
      (n) => tokens[`chart-${n}`] as string,
    );
    assert.equal(new Set(colors).size, 6, theme.id);
    for (const color of colors)
      for (const surface of [
        theme.palette.base,
        theme.palette.surface,
        theme.palette.raised,
      ])
        assert.ok(
          contrastOf(color, surface) >= 3,
          `${color} on ${surface} in ${theme.id}`,
        );
  }
});
