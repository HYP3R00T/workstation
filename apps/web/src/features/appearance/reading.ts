// How text reads and things move, kept in this browser: the size of conversation text and whether panels and
// spinners animate. Both land on the root element, so CSS picks them up everywhere at once.
import { useSyncExternalStore } from "react";

export type TextSize = 13 | 14 | 15 | 16;
export type Motion = "full" | "reduced";
export type Reading = { textSize: TextSize; motion: Motion };

const KEY = "workstation.reading";
const SIZES: readonly TextSize[] = [13, 14, 15, 16];

function read(): Reading {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<
      Record<keyof Reading, unknown>
    >;
    return {
      textSize: SIZES.includes(raw.textSize as TextSize)
        ? (raw.textSize as TextSize)
        : 15,
      motion: raw.motion === "reduced" ? "reduced" : "full",
    };
  } catch {
    return { textSize: 15, motion: "full" };
  }
}

let current = read();
const listeners = new Set<() => void>();

function apply(reading: Reading): void {
  const root = document.documentElement;
  root.style.setProperty("--chat-text", `${reading.textSize}px`);
  root.dataset.motion = reading.motion;
}
apply(current);

export function setReading(patch: Partial<Reading>): void {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  apply(current);
  for (const listener of listeners) listener();
}

export function useReading(): Reading {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

export const TEXT_SIZES = SIZES;
