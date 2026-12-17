// Whether the terminal panel is open under the main area; this device remembers it.
import { useSyncExternalStore } from "react";

const KEY = "workstation.terminal.open";
let open =
  typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1";
const listeners = new Set<() => void>();

export function setTerminalOpen(next: boolean): void {
  if (next === open) return;
  open = next;
  try {
    localStorage.setItem(KEY, next ? "1" : "0");
  } catch {
    // Remembered for this visit only.
  }
  for (const listener of listeners) listener();
}

export function toggleTerminal(): void {
  setTerminalOpen(!open);
}

export function useTerminalOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
  );
}

/** A saved command waiting for the panel to run it in a new terminal. */
export type Run = { command: string; title: string; cwd: string | undefined };
let queued: Run[] = [];
const runListeners = new Set<() => void>();

/** Opens the panel and runs `run` there, in a terminal of its own. */
export function runInTerminal(run: Run): void {
  queued = [...queued, run];
  setTerminalOpen(true);
  for (const listener of runListeners) listener();
}

/** Calls `take` with each command asked for, now and as more come, while the panel is open. */
export function takeRuns(take: (run: Run) => void): () => void {
  const drain = () => {
    const runs = queued;
    queued = [];
    for (const run of runs) take(run);
  };
  runListeners.add(drain);
  drain();
  return () => runListeners.delete(drain);
}
