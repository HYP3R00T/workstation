// Proposals: changes an agent suggests and the owner approves or rejects in the Inbox. A review pass (the owner's
// cheap background model) reads recent conversations and proposes notes to keep or drop; after a piece of work, it can
// propose changes to instructions or skills too. Nothing changes until the owner approves, and an edit to Workstation's
// own code goes to its dev worktree. The design note is docs/discovery/athena-steward.md.
import { readFile, writeFile } from "node:fs/promises";
import type { Proposal } from "@workstation/protocol";

/** Decided proposals kept, newest first; pending ones are always kept. */
const DECIDED_KEEP = 100;

/** The list with `item` added or replacing the one with its id: pending first, then the newest decided. */
export function putProposal(
  list: readonly Proposal[],
  item: Proposal,
): Proposal[] {
  const next = [item, ...list.filter((old) => old.id !== item.id)];
  const pending = next.filter((old) => old.state === "pending");
  const decided = next
    .filter((old) => old.state !== "pending")
    .sort((a, b) => (b.decidedAt ?? b.createdAt) - (a.decidedAt ?? a.createdAt))
    .slice(0, DECIDED_KEEP);
  return [...pending, ...decided];
}

/** Whether `list` already has a pending proposal saying the same. */
export function samePending(
  list: readonly Proposal[],
  item: Pick<Proposal, "target" | "note" | "before" | "after">,
): boolean {
  return list.some(
    (old) =>
      old.state === "pending" &&
      old.target === item.target &&
      old.note?.action === item.note?.action &&
      old.note?.text === item.note?.text &&
      old.before === item.before &&
      old.after === item.after,
  );
}

/**
 * Applies a file edit: `before` replaced by `after`, where `before` must occur exactly once; an empty `before` appends
 * `after` on a line of its own (creating the file).
 */
export async function applyEdit(
  path: string,
  before: string,
  after: string,
): Promise<void> {
  let text = "";
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT" || before !== "")
      throw error;
  }
  if (before === "") {
    const joined = text === "" || text.endsWith("\n") ? text : `${text}\n`;
    await writeFile(
      path,
      `${joined}${after}${after.endsWith("\n") ? "" : "\n"}`,
    );
    return;
  }
  const first = text.indexOf(before);
  if (first < 0)
    throw new Error("The text to replace is no longer in the file.");
  if (text.indexOf(before, first + before.length) >= 0)
    throw new Error("The text to replace occurs more than once.");
  await writeFile(
    path,
    text.slice(0, first) + after + text.slice(first + before.length),
  );
}

/** One suggestion as a review model writes it, before Core checks it. */
export type Suggested = {
  kind?: string;
  scope?: string;
  action?: string;
  text?: string;
  target?: string;
  file?: string;
  before?: string;
  after?: string;
  reason?: string;
};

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
        return parsed.filter(
          (item): item is Suggested =>
            typeof item === "object" && item !== null,
        );
    } catch {}
  }
  return [];
}
