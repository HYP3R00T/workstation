// The conversations open as tabs over the main area, and the one open to the side. Opening a conversation from
// anywhere adds its tab; this device remembers them.
import { useSyncExternalStore } from "react";

export type Tabs = {
  /** Open conversations, in the order their tabs show. */
  open: readonly number[];
  /** The conversation open in the pane beside the main one, if any. */
  side: number | undefined;
};

/** At most this many tabs: opening one more closes the oldest that is not shown. */
export const MOST_TABS = 12;
const KEY = "workstation.tabs.v1";

function load(): Tabs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as unknown;
    if (raw !== null && typeof raw === "object") {
      const { open, side } = raw as { open?: unknown; side?: unknown };
      return {
        open: Array.isArray(open)
          ? open.filter((id): id is number => Number.isInteger(id))
          : [],
        side: Number.isInteger(side) ? (side as number) : undefined,
      };
    }
  } catch {
    // A broken entry starts empty.
  }
  return { open: [], side: undefined };
}

let state: Tabs =
  typeof localStorage === "undefined" ? { open: [], side: undefined } : load();
const listeners = new Set<() => void>();

function set(next: Tabs) {
  if (next.open === state.open && next.side === state.side) return;
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the tabs still work for this visit.
  }
  for (const listener of listeners) listener();
}

export function useTabs(): Tabs {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function tabs(): Tabs {
  return state;
}

/** Adds a tab for `id` after `after` (the one shown), unless it has one; the oldest hidden tab goes past the limit. */
export function addTab(id: number, after?: number): void {
  if (state.open.includes(id)) return;
  const at = after === undefined ? -1 : state.open.indexOf(after);
  const open =
    at === -1
      ? [...state.open, id]
      : [...state.open.slice(0, at + 1), id, ...state.open.slice(at + 1)];
  while (open.length > MOST_TABS) {
    const drop = open.findIndex(
      (item) => item !== id && item !== after && item !== state.side,
    );
    if (drop === -1) break;
    open.splice(drop, 1);
  }
  set({ ...state, open });
}

/** Closes `id`'s tab, and the side pane if it shows it. Returns the tab to show instead when it was the one shown. */
export function closeTab(id: number): number | undefined {
  const at = state.open.indexOf(id);
  const open = state.open.filter((item) => item !== id);
  set({ open, side: state.side === id ? undefined : state.side });
  if (at === -1) return undefined;
  return open[Math.min(at, open.length - 1)];
}

/** Keeps only the tabs whose conversations still exist. */
export function keepTabs(exists: (id: number) => boolean): void {
  const open = state.open.filter(exists);
  const side =
    state.side !== undefined && exists(state.side) ? state.side : undefined;
  if (open.length !== state.open.length || side !== state.side)
    set({ open, side });
}

export function moveTab(id: number, before: number | undefined): void {
  if (!state.open.includes(id) || id === before) return;
  const rest = state.open.filter((item) => item !== id);
  const at = before === undefined ? rest.length : rest.indexOf(before);
  set({
    ...state,
    open: [...rest.slice(0, at), id, ...rest.slice(at)],
  });
}

export function openSide(id: number | undefined): void {
  if (id !== undefined && !state.open.includes(id))
    set({ ...state, open: [...state.open, id], side: id });
  else set({ ...state, side: id });
}

/** The tab `step` places from `current`, wrapping round. */
export function neighbour(
  current: number | undefined,
  step: 1 | -1,
): number | undefined {
  if (state.open.length === 0) return undefined;
  const at = current === undefined ? -1 : state.open.indexOf(current);
  if (at === -1) return state.open[step === 1 ? 0 : state.open.length - 1];
  return state.open[(at + step + state.open.length) % state.open.length];
}
