// The studios that stay loaded: the one on screen, and those the person was in before it, so that going back to one is
// instant and finds it as it was left. Each has a place of its own that moves between the screen and out of sight
// (spare-frame.ts); KeptStudios.tsx draws in them. How many stay is `studios.keepLoaded`, and none does while memory is
// short.
import { useSyncExternalStore } from "react";
import type { StudioPart } from "./frame-words.ts";
import { canMove, move, parking } from "./spare-frame.ts";

type Screen = Extract<StudioPart, { kind: "screen" }>;

export type Kept = {
  studio: string;
  part: Screen;
  shown: boolean;
  /** Where it is drawn. */
  place: HTMLElement;
};

/** The one used last is last. */
let kept: readonly Kept[] = [];
let most = 0;
const listeners = new Set<() => void>();

function set(next: readonly Kept[]): void {
  for (const { studio, place } of kept)
    if (!next.some((item) => item.studio === studio)) place.remove();
  kept = next;
  for (const listener of listeners) listener();
}

export const useKept = (): readonly Kept[] =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => kept,
  );

/** Those that may stay when `limit` are kept out of sight: the ones used last, and always the one on screen. */
export function within<T extends { shown: boolean }>(
  items: readonly T[],
  limit: number,
): T[] {
  const away = items.filter((item) => !item.shown);
  const stay = new Set(limit > 0 ? away.slice(-limit) : []);
  return items.filter((item) => item.shown || stay.has(item));
}

/** How many may stay out of sight from now on. */
export function keepAtMost(limit: number): void {
  most = canMove() ? limit : 0;
  const next = within(kept, most);
  if (next.length !== kept.length) set(next);
}

/** Puts a studio's screen in `slot`, as it was left when it is still loaded. */
export function showIn(slot: Element, studio: string, part: Screen): void {
  const before = kept.find((item) => item.studio === studio);
  const place = before?.place ?? document.createElement("div");
  place.className = "h-full";
  if (!place.isConnected) slot.append(place);
  else if (place.parentElement !== slot) move(place, slot);
  set([
    ...kept.filter((item) => item !== before),
    { studio, part, shown: true, place },
  ]);
}

/** Another screen of the one that shows, or the same with other `params`. */
export function turnTo(studio: string, part: Screen): void {
  set(kept.map((item) => (item.studio === studio ? { ...item, part } : item)));
}

/** Takes it off the screen; it stays loaded when it may. */
export function putAway(studio: string): void {
  const next = within(
    kept.map((item) =>
      item.studio === studio ? { ...item, shown: false } : item,
    ),
    most,
  );
  const stays = next.find((item) => item.studio === studio);
  if (stays !== undefined) move(stays.place, parking());
  set(next);
}

/** Forgets one that is out of sight: it opens anew. */
export function drop(studio: string): void {
  const next = kept.filter((item) => item.shown || item.studio !== studio);
  if (next.length !== kept.length) set(next);
}
