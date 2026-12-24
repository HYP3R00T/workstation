// One short line at the foot of the window about something that was just done: what came of it, and a way to take it back.
import { useSyncExternalStore } from "react";

export type Notice = {
  text: string;
  isError?: boolean;
  action?: { label: string; run: () => void };
};

const STAYS_MS = 8_000;

let notice: Notice | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

/** Shows `next` for a few seconds in place of the last one; nothing takes it away. */
export function notify(next?: Notice): void {
  clearTimeout(timer);
  notice = next;
  if (next !== undefined) timer = setTimeout(() => notify(), STAYS_MS);
  for (const listener of listeners) listener();
}

export const useNotice = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => notice,
  );
