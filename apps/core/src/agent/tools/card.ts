// When a tool is the right one and when something else is better: its card, which the owner sees in Preferences. The model
// reads the same words, in the tool's description and where `abilities` finds it, so that the two cannot differ.
import type { AbilityCard } from "@workstation/protocol";

export const cardLines = (card: AbilityCard | undefined): string[] => [
  ...(card?.use === undefined ? [] : [`Use it for: ${card.use}`]),
  ...(card?.avoid === undefined ? [] : [`Not for: ${card.avoid}`]),
];

/** A tool's description with its card, for a tool that is sent with the first request. */
export const withCard = (text: string, card: AbilityCard): string =>
  [text, ...cardLines(card)].join("\n");
