// Whether Athena's floating panel is open: one switch for the whole page, so the status bar, the rail and a key can
// all open it.
import { useSyncExternalStore } from "react";

let open = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (next === open) return;
  open = next;
  for (const listener of listeners) listener();
}

export function toggleAthenaFloat(next?: boolean): void {
  set(next ?? !open);
}

export function useAthenaFloat(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
  );
}
