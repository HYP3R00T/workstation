// Which component the gallery shows, kept in this browser so the list in the sidebar and the page beside it agree.
import { useSyncExternalStore } from "react";

const KEY = "workstation.gallery.selected";
const listeners = new Set<() => void>();
let current = localStorage.getItem(KEY) ?? undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function selectComponent(id: string) {
  current = id;
  localStorage.setItem(KEY, id);
  for (const listener of listeners) listener();
}

export function useSelectedComponent(): string | undefined {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => undefined,
  );
}
