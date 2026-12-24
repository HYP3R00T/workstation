// The pad, as plain functions over the studio's database: one row for each thing on it, as the canvas part writes it.
import type { StudioContext } from "@workstation/studio-api";

type Color = 1 | 2 | 3 | 4 | 5 | 6;
type Placed = { id: string; x: number; y: number; w: number; h: number };
export type Item =
  | (Placed & { kind: "note"; text: string; color?: Color })
  | (Placed & {
      kind: "box" | "ellipse" | "arrow";
      text?: string;
      color?: Color;
    })
  | { id: string; kind: "stroke"; points: number[]; color?: Color };
export type Change = { put: unknown[]; remove: string[] };
type Database = Pick<StudioContext["db"], "all" | "get" | "run">;

/** Each runs once, in order. Never change one that has run; add another. */
export const TABLES = [
  "CREATE TABLE items(place INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, item TEXT NOT NULL)",
];

/** From the lowest to the top one. */
export const listItems = (db: Database): Item[] =>
  db
    .all<{ item: string }>("SELECT item FROM items ORDER BY place")
    .map(({ item }) => JSON.parse(item) as Item);

const KINDS = ["note", "box", "ellipse", "arrow", "stroke"];
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** A thing as it is kept: only what belongs to it, or an error that says what is wrong. */
export function checked(value: unknown): Item {
  const given = (value ?? {}) as Record<string, unknown>;
  const { id, kind, text, color, points } = given;
  if (typeof id !== "string" || id === "" || id.length > 64)
    throw new Error("Each thing needs an id.");
  if (typeof kind !== "string" || !KINDS.includes(kind))
    throw new Error(`${id}: its kind is one of ${KINDS.join(", ")}.`);
  const tint =
    isNumber(color) && [1, 2, 3, 4, 5, 6].includes(color) ? { color } : {};
  if (kind === "stroke") {
    if (
      !Array.isArray(points) ||
      points.length < 2 ||
      points.length % 2 === 1 ||
      points.length > 20_000 ||
      !points.every(isNumber)
    )
      throw new Error(`${id}: \`points\` is x and y of each point in turn.`);
    return { id, kind, points, ...tint } as Item;
  }
  const [x, y, w, h] = [given.x, given.y, given.w, given.h];
  if (![x, y, w, h].every(isNumber))
    throw new Error(`${id}: \`x\`, \`y\`, \`w\` and \`h\` are numbers.`);
  const words =
    typeof text === "string" ? { text } : kind === "note" ? { text: "" } : {};
  return { id, kind, x, y, w, h, ...words, ...tint } as Item;
}

/** Puts things on the pad, or in the place of those with the same id, and takes others off. */
export function changePad(db: Database, { put, remove }: Change): void {
  for (const id of remove) db.run("DELETE FROM items WHERE id = ?", id);
  for (const item of put.map(checked))
    db.run(
      "INSERT INTO items(id, item) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET item = excluded.item",
      item.id,
      JSON.stringify(item),
    );
}

const NOTE = { w: 180, h: 120 };
const GAP = 24;

/** Notes in rows of four under all that is there, so that they cover nothing. */
export function laidOut(
  items: readonly Item[],
  texts: readonly string[],
  color: number | undefined,
  newId: () => string,
): Item[] {
  let left = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    const xs =
      item.kind === "stroke"
        ? item.points.filter((_, at) => at % 2 === 0)
        : [item.x, item.x + item.w];
    const ys =
      item.kind === "stroke"
        ? item.points.filter((_, at) => at % 2 === 1)
        : [item.y, item.y + item.h];
    for (const x of xs) left = Math.min(left, x);
    for (const y of ys) bottom = Math.max(bottom, y);
  }
  const [x0, y0] = items.length === 0 ? [0, 0] : [left, bottom + GAP];
  return texts
    .map((text) => text.trim())
    .filter((text) => text !== "")
    .map((text, at) =>
      checked({
        id: newId(),
        kind: "note",
        x: x0 + (at % 4) * (NOTE.w + GAP),
        y: y0 + Math.floor(at / 4) * (NOTE.h + GAP),
        ...NOTE,
        text,
        color,
      }),
    );
}

/** What is on the pad as an agent reads it: a drawing only by where it is, for its points say nothing to it. */
export const described = (items: readonly Item[]): unknown[] =>
  items.map((item) => {
    if (item.kind !== "stroke") return item;
    const { points, ...rest } = item;
    let [left, top, right, bottom] = [
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    points.forEach((value, at) => {
      if (at % 2 === 0) {
        left = Math.min(left, value);
        right = Math.max(right, value);
      } else {
        top = Math.min(top, value);
        bottom = Math.max(bottom, value);
      }
    });
    return { ...rest, x: left, y: top, w: right - left, h: bottom - top };
  });
