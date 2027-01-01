// The parts of a prompt that change while a conversation goes on, each a section of its own, so that a change sends that
// part alone and never the fixed instructions again. Whoever reads a request can tell them from the rest by their names.
import type { Message } from "./ai.ts";

/** Their names, in the order a prompt has them, after all that is fixed. */
export const STATE_SECTIONS = [
  "project_status",
  "notes",
  "side_chat",
  "state",
  "plans",
] as const;
export type StateSection = (typeof STATE_SECTIONS)[number];

const NAMES: ReadonlySet<string> = new Set(STATE_SECTIONS);
export const isState = (name: string): boolean => NAMES.has(name);

/**
 * The same messages with these sections after the fixed ones. Durable puts an agent's instructions last, and a provider
 * that takes one prompt alone keeps what it read of it only up to the first change.
 */
export function stateLast(
  messages: readonly Message[],
): readonly Message[] | undefined {
  let moved = false;
  const now = messages.map((message) => {
    if (message.role !== "system" || message.sections === undefined)
      return message;
    const all = Object.entries(message.sections);
    const state = all.filter(([name]) => isState(name));
    if (state.length === 0 || state.length === all.length) return message;
    moved = true;
    return {
      ...message,
      sections: Object.fromEntries([
        ...all.filter(([name]) => !isState(name)),
        ...state,
      ]),
    };
  });
  return moved ? now : undefined;
}
