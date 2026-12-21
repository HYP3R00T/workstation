// Applies the theme: its tokens become CSS custom properties on <html>, and a dark theme adds the `dark` class
// that shadcn/ui switches on. "Same as the system" follows the system's light or dark setting live. A preview (from
// the theme picker or the editor) shows a theme for a moment without saving it.
import type {
  AccentChoice,
  Theme,
  ThemeMode,
} from "@workstation/protocol/themes";
import {
  DEFAULT_THEMES,
  findTheme,
  themeTokens,
  validAccent,
  withAccent,
} from "@workstation/protocol/themes";

export type AppearanceMode = "system" | ThemeMode;

export type Appearance = {
  mode: AppearanceMode;
  light: string;
  dark: string;
  custom: readonly Theme[];
  accent: AccentChoice;
};

/** The appearance settings from stored preference values, with defaults. */
export function appearanceFrom(
  values: Readonly<Record<string, unknown>> | undefined,
): Appearance {
  const mode = values?.["appearance.theme"];
  return {
    mode: mode === "light" || mode === "dark" ? mode : "system",
    light:
      (values?.["appearance.lightTheme"] as string | undefined) ??
      DEFAULT_THEMES.light,
    dark:
      (values?.["appearance.darkTheme"] as string | undefined) ??
      DEFAULT_THEMES.dark,
    custom: (values?.["appearance.customThemes"] as Theme[] | undefined) ?? [],
    accent: validAccent(values?.["appearance.accent"])
      ? (values?.["appearance.accent"] as AccentChoice)
      : "theme",
  };
}

const query = () => window.matchMedia("(prefers-color-scheme: dark)");
let appearance: Appearance = {
  mode: "system",
  ...DEFAULT_THEMES,
  custom: [],
  accent: "theme",
};
let preview: { theme: Theme; ownAccent: boolean } | undefined;
const listeners = new Set<() => void>();

export function systemMode(): ThemeMode {
  return query().matches ? "dark" : "light";
}

/** The theme on screen now, with the chosen accent: the preview, or the one the appearance settings pick. */
export function activeTheme(): Theme {
  if (preview !== undefined) {
    return preview.ownAccent
      ? preview.theme
      : withAccent(preview.theme, appearance.accent);
  }
  const mode = appearance.mode === "system" ? systemMode() : appearance.mode;
  return withAccent(
    findTheme(appearance[mode], mode, appearance.custom),
    appearance.accent,
  );
}

function apply(): void {
  const theme = activeTheme();
  const root = document.documentElement;
  for (const [name, value] of Object.entries(themeTokens(theme))) {
    root.style.setProperty(`--${name}`, value);
  }
  root.classList.toggle("dark", theme.mode === "dark");
  root.style.colorScheme = theme.mode;
  for (const listener of listeners) listener();
}

/** Call once at startup, with the appearance from the cached preferences. */
export function startTheme(initial: Appearance): void {
  appearance = initial;
  apply();
  query().addEventListener("change", apply);
}

export function setAppearance(next: Appearance): void {
  appearance = next;
  apply();
}

/**
 * Show a theme until the preview is cleared with undefined. The chosen accent applies to it too, unless
 * `ownAccent` keeps the theme's own, as the theme editor does to show the accent being edited.
 */
export function previewTheme(
  theme: Theme | undefined,
  { ownAccent = false }: { ownAccent?: boolean } = {},
): void {
  preview = theme === undefined ? undefined : { theme, ownAccent };
  apply();
}

export function onThemeChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
