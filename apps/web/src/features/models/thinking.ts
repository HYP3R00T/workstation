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

export function thinkingLabel(level: string): string {
  return THINKING_LABELS[level] ?? level;
}
