// A conversation as the window shows it: its live stream, and where it stands. One not started yet has a stream too, of
// the workspace alone.
import { useConversation } from "@/features/conversation/chat/use-conversation.ts";
import { ATHENA, type Talk } from "@/state/window/tab-moves.ts";
import { hasBegun, moveDraft, openMade } from "@/state/window/tabs.ts";

export type Conversation = ReturnType<typeof useConversation> & {
  /** The conversation asked for, which is shown once its snapshot is in. */
  selected: number | undefined;
  /** Not started yet. */
  isNew: boolean;
  /** Where the new conversation will go. */
  draftSection: string | undefined;
  /** Opens a conversation made from this one, which the workspace may not list yet. */
  openMade: (id: number) => void;
  /** This one, written as a new one, has begun. */
  hasBegun: (id: number) => void;
  /** The new conversation will go to another section, or outside every project. */
  moveDraft: (section: string | undefined) => void;
};

/** Streams what stands on one side. Each side keeps its unsent messages under its own `outbox`. */
export function useTalk(
  talk: Talk | undefined,
  key: string | undefined,
  outbox?: string,
): Conversation {
  const selected = talk?.type === "conversation" ? talk.of : undefined;
  const stream = useConversation(selected, outbox, outbox === undefined);
  const space = key ?? ATHENA;
  return {
    ...stream,
    conversationId: selected === undefined ? undefined : stream.conversationId,
    selected,
    isNew: talk?.type === "new",
    draftSection: talk?.type === "new" ? talk.section : undefined,
    openMade: (id) => openMade(space, id),
    hasBegun: (id) => hasBegun(space, id),
    moveDraft: (section) => moveDraft(space, section),
  };
}
