// Single segmented control replacing ad-hoc toggle pills across Preferences, Coordinator, and Schedules.
import { cn } from "cn";
import type { ReactNode } from "react";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  icon?: ReactNode;
  hint?: string;
};

/**
 * One segmented bar for mutually exclusive choices.
 * Use `fullWidth` for equal-width form choices and `animated` for smooth transitions.
 */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "md",
  fullWidth = false,
  animated = true,
  className,
}: {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  size?: "sm" | "md";
  fullWidth?: boolean;
  animated?: boolean;
  className?: string;
}) {
  return (
    <fieldset
      aria-label={label}
      className={cn(
        "m-0 rounded-md border border-border/70 bg-muted/40 p-0.5",
        fullWidth
          ? "grid w-full gap-0.5"
          : "inline-flex w-fit items-center gap-0.5",
        className,
      )}
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex items-center justify-center gap-1.5 rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&>svg]:shrink-0 [&>svg:not([class*='size-'])]:size-3.5",
              size === "sm" ? "h-6 px-2.5 text-xs" : "h-7 px-3 text-sm",
              animated && "transition-colors duration-(--motion-duration)",
              selected
                ? "bg-background text-foreground shadow-xs ring-1 ring-border/80"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.icon}
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </fieldset>
  );
}
