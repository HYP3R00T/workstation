// New sign-ins that wait until the owner allows them here, as Core's live line tells them (Preferences › General).
import type { Session } from "@workstation/protocol";
import { useSyncExternalStore } from "react";

let waiting: readonly Session[] = [];
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function showSignIns(next: readonly Session[]): void {
  if (next.length === 0 && waiting.length === 0) return;
  waiting = next;
  for (const listener of listeners) listener();
}

export const useSignIns = () => useSyncExternalStore(subscribe, () => waiting);
