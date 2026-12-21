// The one look of every pick-one grid of colours, icons and faces: cells of one size on one grid, and the same mark
// on the chosen one, a ring set off from its contents. The Appearance accent picker set the style; everything else
// that picks a colour or a symbol uses these, so they cannot drift apart.

import type { ReactNode } from "react";
import { cn } from "../lib/utils.ts";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group.tsx";
import { Hint } from "./Hint.tsx";

/**
 * The mark of the chosen one: one outline with a real gap (an outline offset leaves what is behind showing, where a ring
 * offset paints a box in the background colour that reads as a second, inner border).
 */
const CHOSEN = "outline-2 outline-offset-2 outline-foreground";

/**
 * The cell every choice sits in. Three states, none of which stack: hovering or keyboard focus fills the cell; the
 * chosen one is only its outline, and keeps no fill and no focus ring of the base toggle.
 */
const CELL =
  "size-8 min-w-8 rounded-full p-0 hover:bg-muted focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-0 aria-pressed:bg-transparent aria-pressed:hover:bg-transparent aria-pressed:focus-visible:bg-muted";

/** The columns of a picker that is a grid: a colour row and an icon grid share them, so their cells line up. */
export const PICKER_COLUMNS = 9;

export function PickerGroup({
  label,
  value,
  onChange,
  grid = false,
  className,
  children,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  /** Lay the cells out on the shared columns, rather than in a wrapping row. */
  grid?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <ToggleGroup
      aria-label={label}
      value={value === undefined ? [] : [value]}
      onValueChange={(next) => {
        const choice = next[0];
        if (choice !== undefined) onChange(choice);
      }}
      spacing={1}
      className={cn(
        grid ? "grid w-fit grid-cols-9 gap-1" : "flex-wrap",
        className,
      )}
    >
      {children}
    </ToggleGroup>
  );
}

/** A colour: a dot, ringed when chosen. */
export function ColorChoice({
  value,
  name,
  color,
  chosen,
}: {
  value: string;
  name: string;
  color: string;
  chosen: boolean;
}) {
  return (
    <Hint
      label={name}
      render={
        <ToggleGroupItem value={value} aria-label={name} className={CELL} />
      }
    >
      <span
        aria-hidden="true"
        className={cn("size-5 rounded-full", chosen && CHOSEN)}
        style={{ backgroundColor: color }}
      />
    </Hint>
  );
}

/** A symbol or a face: drawn in the same 20px place a colour's dot takes, ringed the same way when chosen. */
export function GlyphChoice({
  value,
  name,
  chosen,
  round = false,
  large = false,
  children,
}: {
  value: string;
  name: string;
  chosen: boolean;
  /** The ring follows a round picture rather than a square one. */
  round?: boolean;
  /** A bigger picture, such as a face, in a bigger cell. */
  large?: boolean;
  children: ReactNode;
}) {
  return (
    <Hint
      label={name}
      render={
        <ToggleGroupItem
          value={value}
          aria-label={name}
          className={cn(CELL, large && "size-12 min-w-12")}
        />
      }
    >
      <span
        aria-hidden="true"
        className={cn(
          "grid place-items-center",
          large ? "size-9" : "size-5",
          round ? "rounded-full" : "rounded-md",
          chosen && CHOSEN,
        )}
      >
        {children}
      </span>
    </Hint>
  );
}
