// The colours of the Activity page's graph. Each project, model, account and so on keeps the one it got as one of the
// biggest, in this browser, so that a filter never paints it anew. The rest shares one gray.
import type { WorkChoice, WorkGrouping } from "@workstation/protocol";
import { createStore } from "@/lib/store.ts";

export const COLORS = ["#1b9e8a", "#d9722b", "#8b7cf0", "#b58f1b", "#4a90e2"];
export const GRAY = "#7d868b";

const KEY = "workstation.activity-colors.v1";

/** By kind and key, the number of its colour. */
export type Kept = Readonly<Record<string, number>>;

function read(): Kept {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Kept;
  } catch {
    return {};
  }
}

export const kept = createStore<Kept>(read());

export function keep(next: Kept): void {
  if (next === kept.get()) return;
  kept.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // They hold until the page closes.
  }
}

/** What stands for something nobody knows, or for nothing, has no colour of its own. */
const plain = (key: string) =>
  key === "" || key === "none" || key === "earlier" || key.endsWith("?");

/** What the graph is coloured by: conversations and days by their projects. */
export const layerKind = (group: WorkGrouping): WorkGrouping =>
  group === "conversation" || group === "day" ? "project" : group;

/**
 * The colours with those the biggest of `layers` (the most first) still lack. A free one is taken first; only where
 * `all` of the period is shown, one of somebody who is not among the biggest any more, from the smallest up.
 */
export function coloured(
  had: Kept,
  kind: WorkGrouping,
  layers: readonly WorkChoice[],
  all: boolean,
): Kept {
  const own = `${kind} `;
  const size = new Map(layers.map(({ key, tokens }) => [own + key, tokens]));
  const biggest = layers
    .filter(({ key }) => !plain(key))
    .slice(0, COLORS.length)
    .map(({ key }) => own + key);
  const next = { ...had };
  let changed = false;
  for (const one of biggest) {
    if (next[one] !== undefined) continue;
    const owners = Object.keys(next).filter((id) => id.startsWith(own));
    const free = COLORS.findIndex(
      (_, color) => !owners.some((id) => next[id] === color),
    );
    const [smallest] = owners
      .filter((id) => !biggest.includes(id))
      .sort((a, b) => (size.get(a) ?? 0) - (size.get(b) ?? 0));
    if (free !== -1) next[one] = free;
    else if (all && smallest !== undefined) {
      next[one] = next[smallest] ?? 0;
      delete next[smallest];
    } else continue;
    changed = true;
  }
  return changed ? next : had;
}

export const colorOf = (
  colors: Kept,
  kind: WorkGrouping,
  key: string,
): string => COLORS[colors[`${kind} ${key}`] ?? -1] ?? GRAY;
