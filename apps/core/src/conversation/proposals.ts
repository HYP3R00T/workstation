// Proposals: changes to notes, skills, personas and instructions, which the owner approves or rejects in the Inbox. A
// review pass (a cheap model) reads recent conversations and proposes them. The design is docs/designs/learning.md.
import { isDeepStrictEqual } from "node:util";
import type { Proposal } from "@workstation/protocol";

/** Decided proposals kept, newest first; pending ones and those turned down for good are always kept. */
const DECIDED_KEEP = 100;

/** The list with `item` added or replacing the one with its id: pending first, then the newest decided. */
export function putProposal(
  list: readonly Proposal[],
  item: Proposal,
): Proposal[] {
  const next = [item, ...list.filter((old) => old.id !== item.id)];
  const stays = (old: Proposal) => old.state === "pending" || old.never;
  const pending = next.filter(stays);
  const decided = next
    .filter((old) => !stays(old))
    .sort((a, b) => (b.decidedAt ?? b.createdAt) - (a.decidedAt ?? a.createdAt))
    .slice(0, DECIDED_KEEP);
  return [...pending, ...decided];
}

/** Whether `list` already has a pending proposal saying the same. */
export function samePending(
  list: readonly Proposal[],
  item: Pick<Proposal, "target" | "note" | "edit" | "offer">,
): boolean {
  return list.some(
    (old) =>
      old.state === "pending" &&
      old.target === item.target &&
      isDeepStrictEqual(
        [old.note, old.edit, old.offer],
        [item.note, item.edit, item.offer],
      ),
  );
}

/** One suggestion as a review model writes it, before Core checks it. */
type Suggested = Partial<
  Record<
    | "scope"
    | "action"
    | "text"
    | "reason"
    | "do"
    | "file"
    | "replace"
    | "with"
    | "name"
    | "signal",
    string
  >
>;

/**
 * The suggestions in a review model's answer: a JSON array, alone, in a fenced block or after some words; the first
 * array that parses wins. Anything else is none.
 */
export function parseSuggestions(answer: string): Suggested[] {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(answer)?.[1];
  const raw = (fenced ?? answer).trim();
  const end = raw.lastIndexOf("]");
  for (
    let start = raw.indexOf("[");
    start >= 0 && start < end;
    start = raw.indexOf("[", start + 1)
  ) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
      if (Array.isArray(parsed))
        return parsed.flatMap((item): Suggested[] =>
          typeof item === "object" && item !== null
            ? [
                Object.fromEntries(
                  Object.entries(item).filter(
                    ([, value]) => typeof value === "string",
                  ),
                ),
              ]
            : [],
        );
    } catch {}
  }
  return [];
}
