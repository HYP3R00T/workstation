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
  /** Things that went well or are working, such as a live connection. */
  success: string;
  /** Things that need attention, such as an agent waiting on you. */
  warning: string;
  /** Work in progress, such as an agent that is working. */
  info: string;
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
  "success",
  "warning",
  "info",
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
  success: "Success",
  warning: "Warning",
  info: "Working",
};

/** Status colours for a theme saved before they existed. */
export const STATUS_DEFAULTS: Record<
  ThemeMode,
  Pick<ThemePalette, "success" | "warning" | "info">
> = {
  light: { success: "#15803d", warning: "#b45309", info: "#2563eb" },
  dark: { success: "#4ade80", warning: "#fbbf24", info: "#60a5fa" },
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
    success: "#15803d",
    warning: "#b45309",
    info: "#2563eb",
  }),
  theme("workstation-dark", "Workstation Dark", "dark", {
    base: "#08090a",
    surface: "#0f1011",
    raised: "#16171a",
    text: "#f7f8f8",
    muted: "#8a8f98",
    accent: "#e5e5e6",
    onAccent: "#08090a",
    border: "#202226",
    danger: "#ff8598",
    success: "#4ade80",
    warning: "#fbbf24",
    info: "#60a5fa",
  }),
  theme("midnight", "Midnight", "dark", {
    base: "#141416",
    surface: "#0e0e10",
    raised: "#1d1d21",
    text: "#ececf0",
    muted: "#9a9aa3",
    accent: "#ececf0",
    onAccent: "#141416",
    border: "#26262b",
    danger: "#f0857a",
    success: "#6fcf8a",
    warning: "#f0b45a",
    info: "#7aa8f0",
  }),
  theme("daylight", "Daylight", "light", {
    base: "#fbfbfa",
    surface: "#f3f3f1",
    raised: "#ebebe8",
    text: "#1c1c1a",
    muted: "#5f5f5a",
    accent: "#1c1c1a",
    onAccent: "#fbfbfa",
    border: "#dededa",
    danger: "#c0283c",
    success: "#1f7a3a",
    warning: "#a8560a",
    info: "#2459c7",
  }),
  theme("paper", "Paper", "light", {
    base: "#f6f1e7",
    surface: "#efe8da",
    raised: "#e7dfcf",
    text: "#2b2620",
    muted: "#625a4e",
    accent: "#7a4b1e",
    onAccent: "#f6f1e7",
    border: "#d9cfbc",
    danger: "#b23a2e",
    success: "#4f6b1f",
    warning: "#9a5b0a",
    info: "#2f5d8a",
  }),
  theme("everforest", "Everforest", "dark", {
    base: "#2d353b",
    surface: "#272e33",
    raised: "#343f44",
    text: "#d3c6aa",
    muted: "#a7b0a0",
    accent: "#a7c080",
    onAccent: "#2d353b",
    border: "#414b50",
    danger: "#e67e80",
    success: "#a7c080",
    warning: "#dbbc7f",
    info: "#7fbbb3",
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
    success: "#40a02b",
    warning: "#df8e1d",
    info: "#1e66f5",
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
    success: "#859900",
    warning: "#b58900",
    info: "#268bd2",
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
    success: "#a6e3a1",
    warning: "#f9e2af",
    info: "#89b4fa",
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
    success: "#9ece6a",
    warning: "#e0af68",
    info: "#7aa2f7",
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
    success: "#a3be8c",
    warning: "#ebcb8b",
    info: "#81a1c1",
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
    success: "#b8bb26",
    warning: "#fabd2f",
    info: "#83a598",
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
    success: "#9ccfd8",
    warning: "#f6c177",
    info: "#3e8fb0",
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
    success: "#50fa7b",
    warning: "#f1fa8c",
    info: "#8be9fd",
  }),
];

export const DEFAULT_THEMES: Record<ThemeMode, string> = {
  light: "workstation-light",
  dark: "workstation-dark",
};

/** Text needs 4.5:1 against what it sits on, icons and other UI parts 3:1 (WCAG AA). */
export const TEXT_CONTRAST = 4.5;
export const UI_CONTRAST = 3;

/**
 * `color`, made lighter or darker in OKLCH (hue kept) until it reaches `ratio` against every background, as WCAG AA
 * asks; unchanged when it already does.
 */
export function readable(
  color: string,
  backgrounds: readonly string[],
  ratio: number,
  mode: ThemeMode,
): string {
  const passes = (value: string) =>
    backgrounds.every((background) => contrast(value, background) >= ratio);
  if (passes(color)) return color;
  const shade = toOklch(color);
  const step = mode === "light" ? -0.01 : 0.01;
  let result = color;
  for (let tries = 0; tries < 100 && !passes(result); tries++) {
    shade.l = Math.min(1, Math.max(0, shade.l + step));
    result = fromOklch(shade);
  }
  return result;
}

/**
 * The theme's colours for the parts of a chart, such as the context bar: the accent, the three status colours, and
 * two more turned from the accent's hue (from blue when the accent is grey). Each is moved until it shows 3:1 against
 * the surfaces, so a bar reads on any theme, and they stay apart from each other.
 */
function chartColors(
  p: { accent: string; success: string; warning: string; danger: string },
  mode: ThemeMode,
  surfaces: readonly string[],
): string[] {
  const accent = toOklch(p.accent);
  const hue = accent.c >= 0.05 ? accent.h : (250 * Math.PI) / 180;
  // A grey accent has no lightness worth keeping: the turned colours take a middling one for the mode.
  const l = accent.c >= 0.05 ? accent.l : mode === "dark" ? 0.78 : 0.52;
  const turn = (by: number) =>
    fromOklch({
      l,
      c: Math.max(accent.c, 0.13),
      h: hue + (by * Math.PI) / 180,
    });
  const out: string[] = [];
  for (const wanted of [
    p.accent,
    p.success,
    p.warning,
    p.danger,
    turn(120),
    turn(240),
  ]) {
    // A colour too near one already taken (an accent that is green, say) turns until it stands apart.
    const shade = toOklch(wanted);
    let color = readable(wanted, surfaces, UI_CONTRAST, mode);
    for (
      let step = 1;
      step <= 6 && out.some((taken) => near(color, taken));
      step++
    )
      color = readable(
        fromOklch({
          l: shade.l,
          c: Math.max(shade.c, 0.13),
          h: shade.h + (step * 55 * Math.PI) / 180,
        }),
        surfaces,
        UI_CONTRAST,
        mode,
      );
    out.push(color);
  }
  return out;
}

/** Whether two colours are too alike to tell apart in a bar. */
function near(a: string, b: string): boolean {
  const [x, y] = [toOklch(a), toOklch(b)];
  const [ax, ay] = [x.c * Math.cos(x.h), x.c * Math.sin(x.h)];
  const [bx, by] = [y.c * Math.cos(y.h), y.c * Math.sin(y.h)];
  return Math.hypot(x.l - y.l, ax - bx, ay - by) < 0.11;
}

/**
 * The CSS custom properties a theme sets, as the web app's components (shadcn/ui) read them. Text colours are
 * raised to 4.5:1 and the accent and status colours to 3:1 against the surfaces they sit on, so every theme, custom
 * ones included, meets WCAG AA.
 */
export function themeTokens(theme: Theme): Record<string, string> {
  const palette = theme.palette;
  const surfaces = [palette.base, palette.surface, palette.raised];
  const around = [palette.base, palette.surface];
  let accent = readable(palette.accent, around, UI_CONTRAST, theme.mode);
  const onAccent =
    contrast(palette.onAccent, accent) >= TEXT_CONTRAST
      ? palette.onAccent
      : textOn(accent);
  // When neither black nor white text reads on it, the accent moves away from its text.
  accent = readable(
    accent,
    [onAccent],
    TEXT_CONTRAST,
    luminance(onAccent) > 0.5 ? "light" : "dark",
  );
  const p = {
    ...palette,
    text: readable(palette.text, surfaces, TEXT_CONTRAST, theme.mode),
    muted: readable(palette.muted, surfaces, TEXT_CONTRAST, theme.mode),
    accent,
    onAccent,
    danger: readable(palette.danger, around, TEXT_CONTRAST, theme.mode),
    success: readable(
      palette.success ?? STATUS_DEFAULTS[theme.mode].success,
      around,
      UI_CONTRAST,
      theme.mode,
    ),
    warning: readable(
      palette.warning ?? STATUS_DEFAULTS[theme.mode].warning,
      around,
      TEXT_CONTRAST,
      theme.mode,
    ),
    info: readable(
      palette.info ?? STATUS_DEFAULTS[theme.mode].info,
      around,
      UI_CONTRAST,
      theme.mode,
    ),
  };
  const charts = chartColors(p, theme.mode, surfaces);
  return {
    "chart-1": charts[0] ?? p.accent,
    "chart-2": charts[1] ?? p.accent,
    "chart-3": charts[2] ?? p.accent,
    "chart-4": charts[3] ?? p.accent,
    "chart-5": charts[4] ?? p.accent,
    "chart-6": charts[5] ?? p.accent,
    background: p.base,
    foreground: p.text,
    // Light themes raise a card by tinting it like the window, so it reads on the white page without a border.
    card: p.surface,
    "card-foreground": p.text,
    popover: theme.mode === "dark" ? p.surface : p.base,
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
    success: p.success,
    warning: p.warning,
    info: p.info,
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

/**
 * Accent colours that sit on any theme: each has a shade for light themes and one for dark themes. "theme" keeps
 * the theme's own accent, and any "#rrggbb" is a custom accent used as it is in both.
 */
export const ACCENTS = [
  { id: "blue", name: "Blue", light: "#2563eb", dark: "#60a5fa" },
  { id: "violet", name: "Violet", light: "#7c3aed", dark: "#a78bfa" },
  { id: "pink", name: "Pink", light: "#db2777", dark: "#f472b6" },
  { id: "red", name: "Red", light: "#dc2626", dark: "#f87171" },
  { id: "orange", name: "Orange", light: "#ea580c", dark: "#fb923c" },
  { id: "amber", name: "Amber", light: "#d97706", dark: "#fbbf24" },
  { id: "green", name: "Green", light: "#16a34a", dark: "#4ade80" },
  { id: "teal", name: "Teal", light: "#0d9488", dark: "#2dd4bf" },
] as const;

export type AccentChoice = "theme" | (typeof ACCENTS)[number]["id"] | string;

/** Whether a stored accent is one this version knows: "theme", a listed accent or "#rrggbb". */
export function validAccent(value: unknown): value is AccentChoice {
  return (
    value === "theme" ||
    (typeof value === "string" &&
      (HEX.test(value) || ACCENTS.some((accent) => accent.id === value)))
  );
}

/** The accent colour a choice gives on a theme, or undefined to keep the theme's own. */
export function accentColor(
  choice: AccentChoice,
  mode: ThemeMode,
): string | undefined {
  if (HEX.test(choice)) return choice.toLowerCase();
  const accent = ACCENTS.find((item) => item.id === choice);
  return accent?.[mode];
}

type Oklch = { l: number; c: number; h: number };

function toLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function fromLinear(value: number): number {
  return value <= 0.0031308
    ? value * 12.92
    : 1.055 * value ** (1 / 2.4) - 0.055;
}

function rgbOf(color: string): [number, number, number] {
  return [1, 3, 5].map(
    (at) => Number.parseInt(color.slice(at, at + 2), 16) / 255,
  ) as [number, number, number];
}

/** A colour's lightness against black and white, as WCAG measures contrast. */
function luminance(color: string): number {
  const [r, g, b] = rgbOf(color).map(toLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/** sRGB hex to OKLCH (Björn Ottosson's OKLab). */
function toOklch(color: string): Oklch {
  const [r, g, b] = rgbOf(color).map(toLinear) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

/** OKLCH to sRGB hex, lowering the chroma until the colour fits in sRGB. */
function fromOklch({ l, c, h }: Oklch): string {
  for (let chroma = c; ; chroma *= 0.95) {
    const A = chroma * Math.cos(h);
    const B = chroma * Math.sin(h);
    const l_ = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m_ = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s_ = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const rgb = [
      4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
      -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
      -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
    ].map(fromLinear);
    if (rgb.every((v) => v >= -0.001 && v <= 1.001) || chroma < 0.001) {
      return `#${rgb
        .map((v) =>
          Math.round(Math.min(1, Math.max(0, v)) * 255)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")}`;
    }
  }
}

/** Black or white text, whichever reads better on a colour. */
function textOn(color: string): string {
  return contrast(color, "#ffffff") >= contrast(color, "#18181b")
    ? "#ffffff"
    : "#18181b";
}

/**
 * The accent a choice gives on one theme. The hue comes from the choice; the lightness and how vivid it is come
 * from the theme's own accent, so blue on Nord is a soft Nord blue and blue on Dracula a bright one. A theme whose
 * own accent is grey takes the choice's shade as it is. The result keeps at least 3:1 contrast with the
 * background, as buttons and focus rings need.
 */
function adaptAccent(theme: Theme, seed: string): string {
  const own = toOklch(theme.palette.accent);
  const pick = toOklch(seed);
  const colourful = own.c >= 0.05;
  const color: Oklch = {
    l: colourful ? own.l : pick.l,
    c: colourful ? Math.min(pick.c, Math.max(own.c * 1.1, 0.06)) : pick.c,
    h: pick.h,
  };
  const step = theme.mode === "light" ? -0.02 : 0.02;
  let result = fromOklch(color);
  for (
    let tries = 0;
    tries < 25 && contrast(result, theme.palette.base) < 3;
    tries++
  ) {
    color.l = Math.min(0.98, Math.max(0.05, color.l + step));
    result = fromOklch(color);
  }
  return result;
}

/** A theme with its accent replaced by a choice, shaded for that theme; the theme itself when the choice is "theme". */
export function withAccent(theme: Theme, choice: AccentChoice): Theme {
  const seed = accentColor(choice, theme.mode);
  if (seed === undefined) return theme;
  const accent = adaptAccent(theme, seed);
  return {
    ...theme,
    palette: { ...theme.palette, accent, onAccent: textOn(accent) },
  };
}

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
    const color =
      source[key] ??
      (key === "success" || key === "warning" || key === "info"
        ? STATUS_DEFAULTS[v.mode][key]
        : undefined);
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
