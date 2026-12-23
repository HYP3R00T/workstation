// Which widgets say they have nothing to show now. Such a one takes no place on its page, and goes on in the background so
// that it can come back.
import { useSyncExternalStore } from "react";

let idle: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

const keyOf = (id: string, projectId: string | undefined) =>
  `${projectId ?? ""} ${id}`;

export function setIdle(
  id: string,
  projectId: string | undefined,
  on: boolean,
): void {
  const key = keyOf(id, projectId);
  if (idle.has(key) === on) return;
  const next = new Set(idle);
  if (on) next.add(key);
  else next.delete(key);
  idle = next;
  for (const listener of listeners) listener();
}

/** Whether a widget on this page is idle. */
export function useIdle(
  projectId: string | undefined,
): (id: string) => boolean {
  const now = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => idle,
  );
  return (id) => now.has(keyOf(id, projectId));
}
