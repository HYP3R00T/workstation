// Themes: a named set of colours, light or dark, from which every design token of the web app is derived. A theme
// is a small palette rather than every token, so a custom theme stays easy to make and always holds together.
// Built-in themes live here; custom ones are stored in the owner's preferences. Studios will later add themes
// through their manifest, in this same shape. This file has no dependencies, so the web app can import it as is.

export type ThemeMode = "light" | "dark";

/** The colours a theme picks, as six-digit hex. */
export type ThemePalette = {
  /** The main area's background. */
  base: string;
  /** The window around it: sidebars and status bar. */
  surface: string;
  /** Raised and hovered things: your messages, selected rows, muted fills. */
  raised: string;
  text: string;
  /** Secondary text. */
  muted: string;
  /** Buttons, links, focus rings. */
  accent: string;
  /** Text on the accent colour. */
  onAccent: string;
  border: string;
  /** Errors and destructive actions. */
  danger: string;
};

export const PALETTE_KEYS = [
  "base",
  "surface",
  "raised",
  "text",
  "muted",
  "accent",
  "onAccent",
  "border",
  "danger",
] as const satisfies readonly (keyof ThemePalette)[];

export const PALETTE_LABELS: Record<keyof ThemePalette, string> = {
  base: "Background",
  surface: "Window",
  raised: "Raised",
  text: "Text",
  muted: "Secondary text",
  accent: "Accent",
  onAccent: "Text on accent",
  border: "Borders",
  danger: "Danger",
};

export type ThemeFont = "geist" | "system";

export type Theme = {
  /** Built-in themes have plain IDs; custom ones start with "custom-". */
  id: string;
  name: string;
  mode: ThemeMode;
  palette: ThemePalette;
  /** Corner radius in rem. Default 0.625. */
  radius?: number;
  font?: ThemeFont;
};

function theme(
  id: string,
  name: string,
  mode: ThemeMode,
  palette: ThemePalette,
): Theme {
  return { id, name, mode, palette };
}

// Adaptations of public palettes: Catppuccin (catppuccin.com/palette), Tokyo Night, Nord (nordtheme.com),
// Gruvbox, Solarized, Rosé Pine (rosepinetheme.com) and Dracula (draculatheme.com).
export const BUILTIN_THEMES: readonly Theme[] = [
  theme("workstation-light", "Workstation Light", "light", {
    base: "#ffffff",
    surface: "#f4f4f5",
    raised: "#ececee",
    text: "#18181b",
    muted: "#63636c",
    accent: "#27272a",
    onAccent: "#ffffff",
    border: "#e0e0e3",
    danger: "#c0283c",
  }),
  theme("workstation-dark", "Workstation Dark", "dark", {
    base: "#141416",
    surface: "#0b0b0c",
    raised: "#232326",
    text: "#e7e7e9",
    muted: "#a1a1aa",
    accent: "#e7e7e9",
    onAccent: "#18181b",
    border: "#2e2e32",
    danger: "#ff8598",
  }),
  theme("catppuccin-latte", "Catppuccin Latte", "light", {
    base: "#eff1f5",
    surface: "#e6e9ef",
    raised: "#dce0e8",
    text: "#4c4f69",
    muted: "#5c5f77",
    accent: "#8839ef",
    onAccent: "#ffffff",
    border: "#bcc0cc",
    danger: "#d20f39",
  }),
  theme("solarized-light", "Solarized Light", "light", {
    base: "#fdf6e3",
    surface: "#eee8d5",
    raised: "#e5dfcc",
    text: "#073642",
    muted: "#485e65",
    accent: "#006b9a",
    onAccent: "#fdf6e3",
    border: "#c9c3b0",
    danger: "#dc322f",
  }),
  theme("catppuccin-mocha", "Catppuccin Mocha", "dark", {
    base: "#1e1e2e",
    surface: "#181825",
    raised: "#313244",
    text: "#cdd6f4",
    muted: "#bac2de",
    accent: "#cba6f7",
    onAccent: "#1e1e2e",
    border: "#45475a",
    danger: "#f38ba8",
  }),
  theme("tokyo-night", "Tokyo Night", "dark", {
    base: "#1a1b26",
    surface: "#16161e",
    raised: "#24283b",
    text: "#c0caf5",
    muted: "#a9b1d6",
    accent: "#7aa2f7",
    onAccent: "#1a1b26",
    border: "#2f334d",
    danger: "#f7768e",
  }),
  theme("nord", "Nord", "dark", {
    base: "#2e3440",
    surface: "#272c36",
    raised: "#3b4252",
    text: "#eceff4",
    muted: "#d8dee9",
    accent: "#88c0d0",
    onAccent: "#2e3440",
    border: "#434c5e",
    danger: "#bf616a",
  }),
  theme("gruvbox-dark", "Gruvbox Dark", "dark", {
    base: "#282828",
    surface: "#1d2021",
    raised: "#3c3836",
    text: "#ebdbb2",
    muted: "#bdae93",
    accent: "#fabd2f",
    onAccent: "#282828",
    border: "#504945",
    danger: "#fb4934",
  }),
  theme("rose-pine", "Rosé Pine", "dark", {
    base: "#191724",
    surface: "#13111e",
    raised: "#26233a",
    text: "#e0def4",
    muted: "#b0adc7",
    accent: "#c4a7e7",
    onAccent: "#191724",
    border: "#2f2b45",
    danger: "#eb6f92",
  }),
  theme("dracula", "Dracula", "dark", {
    base: "#282a36",
    surface: "#21222c",
    raised: "#44475a",
    text: "#f8f8f2",
    muted: "#b8c0e0",
    accent: "#bd93f9",
    onAccent: "#282a36",
    border: "#44475a",
    danger: "#ff5555",
  }),
];

export const DEFAULT_THEMES: Record<ThemeMode, string> = {
  light: "workstation-light",
  dark: "workstation-dark",
};

/** The CSS custom properties a theme sets, as the web app's components (shadcn/ui) read them. */
export function themeTokens(theme: Theme): Record<string, string> {
  const p = theme.palette;
  return {
    background: p.base,
    foreground: p.text,
    card: p.base,
    "card-foreground": p.text,
    popover: p.base,
    "popover-foreground": p.text,
    primary: p.accent,
    "primary-foreground": p.onAccent,
    secondary: p.raised,
    "secondary-foreground": p.text,
    muted: p.raised,
    "muted-foreground": p.muted,
    accent: p.raised,
    "accent-foreground": p.text,
    destructive: p.danger,
    border: p.border,
    input: p.border,
    ring: p.accent,
    sidebar: p.surface,
    "sidebar-foreground": p.text,
    "sidebar-primary": p.accent,
    "sidebar-primary-foreground": p.onAccent,
    "sidebar-accent": p.raised,
    "sidebar-accent-foreground": p.text,
    "sidebar-border": p.border,
    "sidebar-ring": p.accent,
    radius: `${theme.radius ?? 0.625}rem`,
    "app-font":
      theme.font === "system"
        ? "ui-sans-serif, system-ui, sans-serif"
        : "'Geist Variable', ui-sans-serif, system-ui, sans-serif",
  };
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Checks a theme from storage or an import. Returns the theme, cleaned, or what is wrong with it. */
export function checkTheme(value: unknown): Theme | string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "A theme is a JSON object.";
  }
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !/^custom-[a-z0-9-]{1,60}$/.test(v.id)) {
    return 'A custom theme\'s id starts with "custom-" and uses a-z, 0-9 and -.';
  }
  if (
    typeof v.name !== "string" ||
    v.name.trim() === "" ||
    v.name.length > 80
  ) {
    return "A theme needs a name of up to 80 characters.";
  }
  if (v.mode !== "light" && v.mode !== "dark") {
    return 'A theme\'s mode is "light" or "dark".';
  }
  if (typeof v.palette !== "object" || v.palette === null) {
    return "A theme needs a palette.";
  }
  const source = v.palette as Record<string, unknown>;
  const palette = {} as ThemePalette;
  for (const key of PALETTE_KEYS) {
    const color = source[key];
    if (typeof color !== "string" || !HEX.test(color)) {
      return `The palette's ${key} must be a colour such as #1e1e2e.`;
    }
    palette[key] = color.toLowerCase();
  }
  const out: Theme = { id: v.id, name: v.name.trim(), mode: v.mode, palette };
  if (v.radius !== undefined) {
    if (typeof v.radius !== "number" || v.radius < 0 || v.radius > 1.5) {
      return "A theme's radius is a number of rem from 0 to 1.5.";
    }
    out.radius = v.radius;
  }
  if (v.font !== undefined) {
    if (v.font !== "geist" && v.font !== "system") {
      return 'A theme\'s font is "geist" or "system".';
    }
    out.font = v.font;
  }
  return out;
}

/** Every theme to choose from: the built-in ones, then the owner's. */
export function allThemes(custom: readonly Theme[]): Theme[] {
  return [...BUILTIN_THEMES, ...custom];
}

/** The theme with an ID, falling back to the default for the mode. */
export function findTheme(
  id: string | undefined,
  mode: ThemeMode,
  custom: readonly Theme[],
): Theme {
  const themes = allThemes(custom);
  return (
    themes.find((theme) => theme.id === id && theme.mode === mode) ??
    (themes.find((theme) => theme.id === DEFAULT_THEMES[mode]) as Theme)
  );
}
