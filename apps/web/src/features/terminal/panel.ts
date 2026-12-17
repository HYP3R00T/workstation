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
