// Applies the theme: its tokens become CSS custom properties on <html>, and a dark theme adds the `dark` class
// that shadcn/ui switches on. "Same as the system" follows the system's light or dark setting live. A preview (from
// the theme picker or the editor) shows a theme for a moment without saving it.
import type { Theme, ThemeMode } from "@workstation/protocol/themes";
import {
  DEFAULT_THEMES,
  findTheme,
  themeTokens,
} from "@workstation/protocol/themes";

export type AppearanceMode = "system" | ThemeMode;

export type Appearance = {
  mode: AppearanceMode;
  light: string;
  dark: string;
  custom: readonly Theme[];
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
  };
}

const query = () => window.matchMedia("(prefers-color-scheme: dark)");
let appearance: Appearance = {
  mode: "system",
  ...DEFAULT_THEMES,
  custom: [],
};
let preview: Theme | undefined;
const listeners = new Set<() => void>();

export function systemMode(): ThemeMode {
  return query().matches ? "dark" : "light";
}

/** The theme on screen now: the preview, or the one the appearance settings pick. */
export function activeTheme(): Theme {
  if (preview !== undefined) return preview;
  const mode = appearance.mode === "system" ? systemMode() : appearance.mode;
  return findTheme(appearance[mode], mode, appearance.custom);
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

/** Show a theme until the preview is cleared with undefined. */
export function previewTheme(theme: Theme | undefined): void {
  preview = theme;
  apply();
}

export function onThemeChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
