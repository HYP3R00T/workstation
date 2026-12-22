// Opening a project's page in the main area: its Overview or its Board. One project page is open at a time; opening a
// conversation or starting a new one closes it.
import { useSyncExternalStore } from "react";

export type ProjectTab = "overview" | "board";
export type ProjectPageTarget = { projectId: string; tab: ProjectTab };

let current: ProjectPageTarget | undefined;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

export function openProjectPage(projectId: string, tab: ProjectTab) {
  if (current?.projectId === projectId && current.tab === tab) return;
  current = { projectId, tab };
  emit();
}

export function closeProjectPage() {
  if (current === undefined) return;
  current = undefined;
  emit();
}

/** The project page that is open, if any. */
export function useProjectPage(): ProjectPageTarget | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
