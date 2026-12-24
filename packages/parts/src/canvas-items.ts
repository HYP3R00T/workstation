// What lies on a canvas, and the arithmetic of it: moving, measuring, the line through a drawing's points, and taking
// a change back.
import type { Tint } from "./tint.ts";

export type CanvasNote = {
  id: string;
  kind: "note";
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  color?: Tint | undefined;
};
/** `w` and `h` of an arrow go from its start to its tip, so they may be negative. */
export type CanvasShape = {
  id: string;
  kind: "box" | "ellipse" | "arrow";
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string | undefined;
  color?: Tint | undefined;
};
export type CanvasStroke = {
  id: string;
  kind: "stroke";
  /** x and y of each point after the other. */
  points: number[];
  color?: Tint | undefined;
};
export type CanvasItem = CanvasNote | CanvasShape | CanvasStroke;

/** What was done: things added or changed, and the ids of things removed. */
export type CanvasChange = { put: CanvasItem[]; remove: string[] };
export type Box = { x: number; y: number; w: number; h: number };

export function boxOf(item: CanvasItem): Box {
  if (item.kind !== "stroke")
    return {
      x: Math.min(item.x, item.x + item.w),
      y: Math.min(item.y, item.y + item.h),
      w: Math.abs(item.w),
      h: Math.abs(item.h),
    };
  const xs = item.points.filter((_, at) => at % 2 === 0);
  const ys = item.points.filter((_, at) => at % 2 === 1);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Around all of them; undefined when there are none. */
export function around(items: readonly CanvasItem[]): Box | undefined {
  if (items.length === 0) return undefined;
  const boxes = items.map(boxOf);
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
    h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
  };
}

export const touches = (a: Box, b: Box): boolean =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

export const moved = <Item extends CanvasItem>(
  item: Item,
  dx: number,
  dy: number,
): Item =>
  item.kind === "stroke"
    ? {
        ...item,
        points: item.points.map((value, at) =>
          tidy(value + (at % 2 === 0 ? dx : dy)),
        ),
      }
    : { ...item, x: tidy(item.x + dx), y: tidy(item.y + dy) };

export const tidy = (value: number): number => Math.round(value * 10) / 10;

/** A smooth line through a drawing's points, as an SVG path. */
export function pathOf(points: readonly number[]): string {
  const [x0 = 0, y0 = 0] = points;
  if (points.length <= 2) return `M${x0},${y0}l0.01,0`;
  let path = `M${x0},${y0}`;
  for (let at = 2; at < points.length - 2; at += 2) {
    const [x = 0, y = 0, nextX = 0, nextY = 0] = points.slice(at, at + 4);
    path += `Q${x},${y} ${tidy((x + nextX) / 2)},${tidy((y + nextY) / 2)}`;
  }
  return `${path}L${points.at(-2)},${points.at(-1)}`;
}

/** The things after a change: changed ones stay where they lie, new ones come on top. */
export function changed(
  items: readonly CanvasItem[],
  { put, remove }: CanvasChange,
): CanvasItem[] {
  const news = new Map(put.map((item) => [item.id, item]));
  const gone = new Set(remove);
  const kept = items
    .filter(({ id }) => !gone.has(id))
    .map((item) => {
      const next = news.get(item.id) ?? item;
      news.delete(item.id);
      return next;
    });
  return [...kept, ...news.values()];
}

/** The change that takes one back, from the things as they were before it. */
export function opposite(
  before: readonly CanvasItem[],
  { put, remove }: CanvasChange,
): CanvasChange {
  const had = new Map(before.map((item) => [item.id, item]));
  return {
    put: [...put.map(({ id }) => id), ...remove].flatMap(
      (id) => had.get(id) ?? [],
    ),
    remove: put.flatMap(({ id }) => (had.has(id) ? [] : [id])),
  };
}
