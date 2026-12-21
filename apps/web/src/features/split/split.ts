// The conversation open beside the main one, if any: the split view is never more than two panes. This device
// remembers it.
import { useSyncExternalStore } from "react";

const KEY = "workstation.split.v1";

function load(): number | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    return Number.isInteger(raw) ? (raw as number) : undefined;
  } catch {
    // A broken entry starts with no split.
    return undefined;
  }
}

let side: number | undefined =
  typeof localStorage === "undefined" ? undefined : load();
const listeners = new Set<() => void>();

/** Opens `id` beside the main conversation, or closes the side pane when undefined. */
export function openSide(id: number | undefined): void {
  if (id === side) return;
  side = id;
  try {
    localStorage.setItem(KEY, JSON.stringify(id ?? null));
  } catch {
    // Storage full or blocked: the split still works for this visit.
  }
  for (const listener of listeners) listener();
}

export function sideNow(): number | undefined {
  return side;
}

export function useSide(): number | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => side,
  );
}
