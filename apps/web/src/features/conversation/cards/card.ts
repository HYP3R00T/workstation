// A card as its call wrote it, and what the owner chose on each one.
import type { Card, CardAnswer, Item, Text } from "@workstation/protocol";
import { createContext } from "react";

/** The card in a call's arguments. Core checked it before it said the card was shown. */
export function cardFrom(args: Text): Card | undefined {
  if (args.truncated) return undefined;
  try {
    return JSON.parse(args.text) as Card;
  } catch {
    return undefined;
  }
}

export type Cards = {
  conversationId: number | undefined;
  /** The ids chosen, by the call that showed the card. */
  answers: ReadonlyMap<string, readonly string[]>;
  /** Sends the choice as the owner's message; resolves to a problem to show. */
  answer: (
    card: CardAnswer,
    labels: readonly string[],
  ) => Promise<string | undefined>;
};

/** Absent where a transcript is only read: its cards take no answer. */
export const CardsContext = createContext<Cards | undefined>(undefined);

export function cardAnswers(
  items: readonly Item[],
  outbox: readonly { attachments?: { card?: CardAnswer | undefined } }[],
): Map<string, readonly string[]> {
  const answers = new Map<string, readonly string[]>();
  for (const item of items)
    if (item.kind === "user" && item.card !== undefined)
      answers.set(item.card.callId, item.card.chosen);
  for (const { attachments } of outbox)
    if (attachments?.card !== undefined)
      answers.set(attachments.card.callId, attachments.card.chosen);
  return answers;
}
