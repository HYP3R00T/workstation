// Which answer's steps the Activity panel shows, for each conversation. Kept apart from the toolbox, as every side of a
// split shows its own conversation.
import { createStore } from "@/lib/store.ts";

/** By conversation, an entry of the answer; none for the newest one, which the panel then follows. */
const shown = createStore<Readonly<Record<number, number>>>({});

export const useShownAnswer = (
  conversationId: number | undefined,
): number | undefined => {
  const all = shown.use();
  return conversationId === undefined ? undefined : all[conversationId];
};

export function showAnswer(conversationId: number, entry: number | undefined) {
  const { [conversationId]: _, ...rest } = shown.get();
  shown.set(entry === undefined ? rest : { ...rest, [conversationId]: entry });
}
