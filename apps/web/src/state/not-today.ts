// What the person put off until tomorrow, by its key in this browser.
import { useCallback } from "react";
import { createStore } from "@/lib/store.ts";

const KEY = "workstation.not-today";

type Off = { day: string; keys: readonly string[] };

const today = () => new Date().toDateString();

function read(): Off {
  try {
    const { day, keys } = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? {};
    if (day === today() && Array.isArray(keys)) return { day, keys };
  } catch {
    // Storage is blocked, or not ours to read.
  }
  return { day: today(), keys: [] };
}

const store = createStore<Off>(read());

export function notToday(key: string): void {
  const now = store.get();
  const day = today();
  store.set({ day, keys: [...(now.day === day ? now.keys : []), key] });
  try {
    localStorage.setItem(KEY, JSON.stringify(store.get()));
  } catch {
    // Storage is full or blocked: it lasts until the page is closed.
  }
}

/** Whether something is put off, by its key. */
export function useNotToday(): (key: string) => boolean {
  const off = store.use();
  return useCallback(
    (key) => off.day === today() && off.keys.includes(key),
    [off],
  );
}
