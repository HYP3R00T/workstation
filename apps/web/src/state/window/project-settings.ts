// Opening a project's settings page from anywhere: the project's menu, the setup sidebar, Preferences' Projects list
// or the command palette. One project page is open at a time; choosing any other Preferences page closes it.
import type { PreferenceTab } from "@workstation/protocol/settings";
import { useSyncExternalStore } from "react";

/** The parts of a project's page, as the computer's own pages are grouped. */
export type ProjectSettingsTab = "general" | "conversations" | "abilities";

let current: string | undefined;
/** The part shown, which stays when going from one project to the next. */
let tab: ProjectSettingsTab = "general";
/** Counts the asks, so asking again for the page already chosen still opens Preferences. */
let asked = 0;
const listeners = new Set<() => void>();
const emit = () => {
  for (const listener of listeners) listener();
};

export function openProjectSettings(
  projectId: string,
  at: ProjectSettingsTab = tab,
) {
  current = projectId;
  tab = at;
  asked += 1;
  emit();
}

export function closeProjectSettings() {
  if (current === undefined) return;
  current = undefined;
  emit();
}

/** Preferences was asked for: a page of its own takes the place of a project's settings, no page keeps them open. */
export function preferencesAsked(tab: PreferenceTab | undefined) {
  if (tab !== undefined) closeProjectSettings();
}

export function projectSettingsTarget(): string | undefined {
  return current;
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
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, projectSettingsTarget);
}

export function useProjectSettingsTab(): ProjectSettingsTab {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => tab,
  );
}
