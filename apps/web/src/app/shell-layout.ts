// The widths and the open sides of the window, remembered in this browser.

import { useEffect, useState } from "react";
import { clientPreferences } from "@/state/preferences.tsx";
import type { Activity } from "@/state/shell.ts";

export const LAYOUT_ID = "workstation.shell.v2";

export const PRIMARY_KEY = "workstation.shell.primary";

export const SECONDARY_KEY = "workstation.shell.secondary";

export const PRIMARY_WIDTH_KEY = "workstation.shell.primaryWidth";

/** The primary sidebar's width when expanded, in px: it can be dragged between these. */
export const PRIMARY_WIDTH = { min: 160, max: 360, initial: 208 };

/** An area's list, in px: it opens at `initial` until its edge is dragged. A double-click on the edge goes back to it. */
export const LIST_WIDTH = { min: 200, initial: 280 };

export const LIST_WIDTH_KEY = "workstation.shell.listWidth";

/** What is kept while the owner has not dragged the edge. */
const NOT_CHOSEN = "default";

/** The width the list opens with. */
export function listWidth(): number {
  const value = Number(localStorage.getItem(LIST_WIDTH_KEY));
  return value >= LIST_WIDTH.min ? value : LIST_WIDTH.initial;
}

export function keepListWidth(px: number): void {
  const width = Math.round(px);
  localStorage.setItem(
    LIST_WIDTH_KEY,
    width === LIST_WIDTH.initial ? NOT_CHOSEN : String(width),
  );
}

/**
 * Once in each browser: before, the list's width was kept only as a share of the window. One that is hidden, at the
 * old default share or at the least width was not chosen, and gives way to the new default; any other is kept.
 */
export function adoptListWidth(size: {
  inPixels: number;
  asPercentage: number;
}): void {
  if (localStorage.getItem(LIST_WIDTH_KEY) !== null) return;
  const chosen =
    size.inPixels > LIST_WIDTH.min + 1 &&
    Math.abs(size.asPercentage - OLD_SHARE) > 0.05;
  keepListWidth(chosen ? size.inPixels : LIST_WIDTH.initial);
}

const OLD_SHARE = 18;

const NARROW = "(max-width: 900px)";

export const ACTIVITY_KEY = "workstation.shell.activity";

export function storedActivity(): Exclude<Activity, "preferences"> {
  const value = localStorage.getItem(ACTIVITY_KEY);
  return value === "home" ||
    value === "inbox" ||
    value === "studios" ||
    value === "artifacts" ||
    value === "schedules" ||
    value === "activity" ||
    value === "usage" ||
    value === "gallery"
    ? value
    : "conversations";
}

/** Where the app opens: Home, unless Appearance's "Open at start" says where the owner left off. */
export function startActivity(): Exclude<Activity, "preferences"> {
  return clientPreferences()?.values["appearance.openAtStart"] === "last"
    ? storedActivity()
    : "home";
}

export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const media = window.matchMedia(NARROW);
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

export function stored(key: string, fallback: boolean): boolean {
  const value = localStorage.getItem(key);
  return value === null ? fallback : value === "true";
}

export function storedWidth(): number {
  const value = Number(localStorage.getItem(PRIMARY_WIDTH_KEY));
  return Number.isFinite(value) && value >= PRIMARY_WIDTH.min
    ? Math.min(value, PRIMARY_WIDTH.max)
    : PRIMARY_WIDTH.initial;
}

// On the group, for its own panels only (not a split inside the main area).
// Where the sidebars' sizes are saved. While the right sidebar is hidden only for a new conversation, nothing is saved,
// so the owner's own choice survives a reload.
let layoutLocked = false;
/** While the window changes shape by itself, its widths are not the owner's choice and are not kept. */
export const lockLayout = (locked: boolean) => {
  layoutLocked = locked;
};

export const layoutStorage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => {
    if (!layoutLocked) localStorage.setItem(key, value);
  },
};

export const SLIDE =
  "[&>[data-slot=resizable-panel]]:transition-[flex-grow] [&>[data-slot=resizable-panel]]:duration-(--motion-duration) [&>[data-slot=resizable-panel]]:ease-(--motion-ease)";
