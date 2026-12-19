// A short row of choices of which exactly one is picked: a value, as a select or radio buttons would set it. It looks
// like Tabs (the same grey track, height and chosen pill), but Tabs switch which panel shows, while this sets a value.
// Built on the toggle group, so the arrow keys move between options and a screen reader says which one is chosen.
// One height everywhere; `fullWidth` gives each option an equal share of the row, as in a form. `iconOnly` shows only
// each option's icon, its label then in the tooltip, for a compact view switch.

import { Toggle } from "@base-ui/react/toggle";
import { ToggleGroup } from "@base-ui/react/toggle-group";
import { cn } from "cn";
import type { ReactNode } from "react";
import { Hint } from "./Hint.tsx";

export type SegmentedOption<T extends string> = {
  value: T;
  label: string;
  icon?: ReactNode;
  /** A tooltip for the option. */
  hint?: string;
};

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  fullWidth = false,
  iconOnly = false,
  className,
}: {
  label: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  fullWidth?: boolean;
  iconOnly?: boolean;
  className?: string;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={[value]}
      onValueChange={(next) => {
        // Pressing the chosen option again would leave none chosen: keep it.
        const picked = next[0] as T | undefined;
        if (picked !== undefined) onChange(picked);
      }}
      className={cn(
        "h-8 shrink-0 items-center gap-0.5 rounded-lg bg-muted p-[3px]",
        fullWidth ? "grid w-full" : "inline-flex w-fit",
        className,
      )}
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {options.map((option) => (
        <Hint
          key={option.value}
          label={option.hint ?? (iconOnly ? option.label : undefined)}
          render={
            <Toggle
              value={option.value}
              aria-label={iconOnly ? option.label : undefined}
              className={cn(
                "inline-flex h-full min-w-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-foreground/60 outline-none transition-colors duration-(--motion-duration) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[pressed]:bg-background data-[pressed]:text-foreground data-[pressed]:shadow-sm dark:text-muted-foreground border border-transparent dark:data-[pressed]:border-input dark:data-[pressed]:bg-input/30 dark:data-[pressed]:text-foreground [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                iconOnly && "aspect-square px-0",
              )}
            />
          }
        >
          {option.icon}
          {iconOnly ? null : <span className="truncate">{option.label}</span>}
        </Hint>
      ))}
    </ToggleGroup>
  );
}
