// Opening a project's settings page from anywhere: the project's menu, the setup sidebar, Preferences' Projects list
// or the command palette. One project page is open at a time; choosing any other Preferences page closes it.
import { useSyncExternalStore } from "react";

let current: string | undefined;
/** Counts the asks, so asking again for the page already chosen still opens Preferences. */
let asked = 0;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

export function openProjectSettings(projectId: string) {
  current = projectId;
  asked += 1;
  emit();
}

export function closeProjectSettings() {
  if (current === undefined) return;
  current = undefined;
  emit();
}

/** How many times a project's settings were asked for: changes with every ask. */
export function useProjectSettingsAsked(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => asked,
  );
}

/** The project whose settings page is open, if any. */
export function useProjectSettingsTarget(): string | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
