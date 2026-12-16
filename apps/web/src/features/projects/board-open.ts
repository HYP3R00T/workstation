// Opening a project's board in the main area, from the project's menu. One board is open at a time; opening a
// conversation or starting a new one closes it.
import { useSyncExternalStore } from "react";

let current: string | undefined;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

export function openProjectBoard(projectId: string) {
  current = projectId;
  emit();
}

export function closeProjectBoard() {
  if (current === undefined) return;
  current = undefined;
  emit();
}

/** The project whose board is open, if any. */
export function useProjectBoardTarget(): string | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
