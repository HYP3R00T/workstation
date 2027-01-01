// Pi's thinking levels, named for people.
export const THINKING_LABELS: Record<string, string> = {
  off: "No thinking",
  minimal: "Minimal thinking",
  low: "Low thinking",
  medium: "Medium thinking",
  high: "High thinking",
  xhigh: "Extra high thinking",
  max: "Most thinking",
};

/** The levels from the least one that the program has. */
export function levelsFrom(least: string | undefined): string[] {
  const levels = Object.keys(THINKING_LABELS);
  return levels.slice(Math.max(0, levels.indexOf(least ?? "")));
}

export function thinkingLabel(level: string): string {
  return THINKING_LABELS[level] ?? level;
}

const SHORT: Record<string, string> = {
  off: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

/** The level in a word, beside the model's name. */
export function thinkingShort(level: string): string {
  return SHORT[level] ?? level;
}
