// What the Activity panel shows, for each conversation: which answer's steps, or those of a helper that worked in it. Kept
// apart from the toolbox, as every side of a split shows its own conversation.
import { createStore } from "@/lib/store.ts";

/** A helper of Claude Code's: its own id or the step that started it, and what it is called until that is read. */
export type ShownHelper = { id: string; title: string };

type Shown = { entry?: number; helper?: ShownHelper };

/** By conversation; nothing for its newest answer, which the panel then follows. */
const shown = createStore<Readonly<Record<number, Shown>>>({});

const useShown = (conversationId: number | undefined): Shown => {
  const all = shown.use();
  return (conversationId === undefined ? undefined : all[conversationId]) ?? {};
};

/** An entry of the answer; none for the newest one. */
export const useShownAnswer = (
  conversationId: number | undefined,
): number | undefined => useShown(conversationId).entry;

export const useShownHelper = (
  conversationId: number | undefined,
): ShownHelper | undefined => useShown(conversationId).helper;

export function showAnswer(conversationId: number, entry: number | undefined) {
  const { [conversationId]: _, ...rest } = shown.get();
  shown.set(
    entry === undefined ? rest : { ...rest, [conversationId]: { entry } },
  );
}

/** Shows a helper in place of the answer, or with none the answer again. */
export function showHelper(
  conversationId: number,
  helper: ShownHelper | undefined,
) {
  const { helper: _, ...answer } = shown.get()[conversationId] ?? {};
  shown.set({
    ...shown.get(),
    [conversationId]: helper === undefined ? answer : { ...answer, helper },
  });
}
