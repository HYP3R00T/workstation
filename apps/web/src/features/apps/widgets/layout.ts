// What a layout is and the moves in it, apart from where it is kept (surfaces.ts).
import {
  type Placed,
  START_LAYOUTS,
  type WidgetSize,
  type WidgetState,
} from "@workstation/protocol";
import { GAP } from "./pack.ts";

/** What sits on a surface: as arranged, or as it starts. */
export function layoutOf(
  { surfaces }: WidgetState,
  surface: string,
): readonly Placed[] {
  return surfaces[surface] ?? START_LAYOUTS[surface] ?? [];
}

/** The layout with a widget moved to where another one sits. */
export function movedTo(
  layout: readonly Placed[],
  widget: string,
  target: string,
): readonly Placed[] {
  const from = layout.findIndex((item) => item.widget === widget);
  const to = layout.findIndex((item) => item.widget === target);
  const moving = layout[from];
  if (moving === undefined || to < 0 || from === to) return layout;
  const rest = layout.filter((item) => item !== moving);
  rest.splice(to, 0, moving);
  return rest;
}

const within = (value: number, least: number, most: number) =>
  Math.min(most, Math.max(least, Math.round(value)));

export const sized = (width: number, height: number): WidgetSize => [
  within(width, 3, 12),
  within(height, 1, 12),
];

/** The layout with a widget in another size. `fixed` says whether it keeps that height, or is as high as what it shows. */
export function resized(
  layout: readonly Placed[],
  widget: string,
  size: WidgetSize,
  fixed: boolean,
): readonly Placed[] {
  return layout.map((item) =>
    item.widget === widget
      ? { widget, size, ...(fixed ? { fixed } : {}) }
      : item,
  );
}

/** A row and the gap after it, in pixels. */
export const ROW = 84;

export const pixelsOf = (rows: number): number => rows * ROW - GAP;

export const rowsOf = (pixels: number): number =>
  Math.round((pixels + GAP) / ROW);
