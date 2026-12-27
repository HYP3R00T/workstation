// The widths of the parts of the window, remembered in this browser.

import { useEffect, useState } from "react";

/** The list at the left, in px. A double-click on its edge goes back to `initial`. */
export const LIST_WIDTH = { min: 180, max: 420, initial: 232 };

const LIST_WIDTH_KEY = "workstation.shell.list";

export const listWidth = (): number => {
  const value = Number(localStorage.getItem(LIST_WIDTH_KEY));
  return value >= LIST_WIDTH.min && value <= LIST_WIDTH.max
    ? value
    : LIST_WIDTH.initial;
};

export const keepListWidth = (px: number): void =>
  localStorage.setItem(LIST_WIDTH_KEY, String(Math.round(px)));

/** How much of the room the chat has, in percent: with something on its right, and with a studio beside it. */
export const SHARES = {
  right: { min: 25, max: 72, initial: 50 },
  studio: { min: 25, max: 72, initial: 38 },
};
export type Beside = keyof typeof SHARES;

const shareKey = (beside: Beside) => `workstation.shell.share.${beside}`;

export function shareOf(beside: Beside): number {
  const { min, max, initial } = SHARES[beside];
  const value = Number(localStorage.getItem(shareKey(beside)));
  return value >= min && value <= max ? value : initial;
}

export const keepShare = (beside: Beside, percent: number): void =>
  localStorage.setItem(shareKey(beside), percent.toFixed(1));

export const within = (
  value: number,
  { min, max }: { min: number; max: number },
): number => Math.min(max, Math.max(min, value));

const NARROW = "(max-width: 900px)";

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
