// Asking the panel to open a subagent's conversation: a card in the chat names the task it handed over, and the
// Agents section opens the child that was given it, once it has the list. One request is held until it is taken.
import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let held: { task: string; id?: number; at: number } | undefined;

/** Asks the panel to open a subagent: the child conversation `id` when the call recorded it, else the one that was given this task. */
export function requestAgent(task: string, id?: number): void {
  held = { task, ...(id === undefined ? {} : { id }), at: Date.now() };
  for (const listener of listeners) listener();
}

/** The task of a request not yet taken. */
export function useAgentRequest():
  | { task: string; id?: number; at: number }
  | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => held,
  );
}

/** Marks the request as taken. */
export function takeAgentRequest(): void {
  held = undefined;
  for (const listener of listeners) listener();
}
