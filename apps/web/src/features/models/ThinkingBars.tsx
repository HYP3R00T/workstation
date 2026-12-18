// How hard a model thinks, drawn as steps that widen with their cost: each wider step costs more, roughly by its token
// multiplier, so the control is honest at a glance. High and above turn amber, the "this costs more" colour.
import { cn } from "@workstation/ui";

/** Each level's width in px, roughly its cost: off ~0.2×, low ~0.5×, medium 1×, high ~2.5×, max ~6×. */
const WIDTH: Record<string, number> = {
  minimal: 5,
  low: 7,
  medium: 10,
  high: 16,
  xhigh: 20,
  max: 24,
};
const COSTLY = new Set(["high", "xhigh", "max"]);

export function ThinkingBars({
  level,
  levels,
  className,
}: {
  level: string;
  /** The model's levels, least first; "off" draws no step. */
  levels: readonly string[];
  className?: string;
}) {
  const steps = levels.filter((item) => item !== "off");
  if (steps.length === 0) return null;
  const reached = steps.indexOf(level);
  return (
    <span
      role="img"
      aria-label={`Thinking: ${level}`}
      className={cn("inline-flex items-center gap-0.5", className)}
    >
      {steps.map((step, index) => (
        <span
          key={step}
          style={{ width: WIDTH[step] ?? 8 }}
          className={cn(
            "h-1.5 rounded-full",
            index > reached
              ? "bg-foreground/15"
              : COSTLY.has(step)
                ? "bg-warning"
                : "bg-success",
          )}
        />
      ))}
    </span>
  );
}
