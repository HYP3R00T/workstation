// The cards of a conversation: what was answered on them, and how an answer is sent.
import { useMemo } from "react";
import { type Cards, cardAnswers } from "@/features/conversation/cards/card.ts";
import type { useConversation } from "./use-conversation.ts";

export function useCards({
  conversationId,
  items,
  outbox,
  send,
}: Pick<
  ReturnType<typeof useConversation>,
  "conversationId" | "items" | "outbox" | "send"
>): Cards {
  return useMemo(
    () => ({
      conversationId,
      answers: cardAnswers(items, outbox),
      answer: (card, labels) =>
        send(labels.join(", ") || "None", undefined, { card }),
    }),
    [conversationId, items, outbox, send],
  );
}
