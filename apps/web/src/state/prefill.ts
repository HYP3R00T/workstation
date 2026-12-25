// Text for the next message box that shows: a page that starts a conversation about something (a pull request on a
// project's GitHub list) leaves its text here, and the box takes it once, so the owner reads and sends it themself.
import type { QueuedMessage } from "@workstation/protocol";

let pending: string | undefined;
const listeners = new Set<() => void>();

export function prefillComposer(text: string): void {
  pending = text;
  for (const listener of listeners) listener();
}

/** Leaves text for the box that takes this one's place, not for this one. */
export function handOverText(text: string): void {
  pending = text === "" ? undefined : text;
}

/** The owner's messages that had not reached the agent, as Stop gives them back: Core drops them with the answer. */
export const unsent = (
  queued: readonly QueuedMessage[],
): readonly QueuedMessage[] =>
  queued.filter(
    (item) => item.from === undefined || item.from.trust === "owner",
  );

/** The waiting text, now taken: the next box gets nothing. */
export function takePrefill(): string | undefined {
  const text = pending;
  pending = undefined;
  return text;
}

export function onPrefill(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
