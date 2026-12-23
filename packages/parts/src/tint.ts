// The colours things can have: the six the app's charts use, by number, so that they fit every theme.
export type Tint = 1 | 2 | 3 | 4 | 5 | 6;
export const TINTS: readonly Tint[] = [1, 2, 3, 4, 5, 6];
const NAMES = ["Blue", "Orange", "Teal", "Yellow", "Pink", "Green"];

export const tintName = (tint: Tint): string => NAMES[tint - 1] ?? "";
export const tintColor = (tint: Tint | undefined): string =>
  tint === undefined ? "var(--muted-foreground)" : `var(--series-${tint})`;

/** A pale fill the theme's own text is readable on. */
export const tintFill = (tint: Tint | undefined): string =>
  `color-mix(in oklab, ${tintColor(tint)} 22%, var(--background))`;
