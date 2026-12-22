// What a studio's open screen says is selected. It goes with the next message, once; the person can take it off first.
import type { StudioSelection } from "@workstation/protocol";
import { useSyncExternalStore } from "react";

let selection: StudioSelection | undefined;
/** The one that was sent or taken off: it stays away until something else is selected. */
let done: string | undefined;
const listeners = new Set<() => void>();

function set(next: StudioSelection | undefined) {
  selection = next;
  for (const listener of listeners) listener();
}

export function select(next: StudioSelection | undefined): void {
  const key = JSON.stringify(next);
  if (key === JSON.stringify(selection) || key === done) return;
  done = undefined;
  set(next);
}

/** The person took it off, or it went with a message. */
export function dropSelection(): void {
  done = JSON.stringify(selection);
  set(undefined);
}

export const useSelection = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => selection,
  );
