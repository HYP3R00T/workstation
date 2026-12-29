// Whether a finished answer is news for the owner. One piece of work can take the answers of Athena, a Lead and several
// workers, and only the last of them says what was done: the others are quiet.
import type { Item } from "@workstation/protocol";
import type { StoredConversation } from "../workspace/workspace.ts";

/** What wakes an agent about work it has already, and asks nothing new of it. */
const ABOUT_WORK = new Set(["worker_report", "worker_message", "notice"]);

type Request = {
  /** The owner asked, so the answer is for them. */
  byOwner: boolean;
  /** Another agent asked. */
  byAgent: boolean;
  /** When the work on it began, in milliseconds since the epoch. */
  at: number;
};

/** What the newest answer in a page of items, oldest first, works on; undefined when it is further back. */
export function requestOf(items: readonly Item[]): Request | undefined {
  const index = items.findLastIndex(
    (item) =>
      // A project's update is one of its own for Athena: other projects' work does not hold its news back.
      (item.kind === "note" && item.projectUpdate !== undefined) ||
      (item.kind === "user" && !ABOUT_WORK.has(item.from?.wake ?? "")),
  );
  const item = items[index];
  if (item === undefined) return undefined;
  const wake =
    item.kind === "user" ? (item.from?.wake ?? "owner_message") : "notice";
  const first = items
    .slice(index)
    .find((next) => next.kind === "assistant" && next.workStartedAt);
  return {
    byOwner: wake === "owner_message",
    byAgent: wake === "delegation",
    at: (first?.kind === "assistant" ? first.workStartedAt : undefined) ?? 0,
  };
}

/**
 * Whether the owner need not hear of an answer: the agent that asked for it is told and goes on from there, or work
 * handed out for the same request still runs. `handedOut` is when each piece that still runs began.
 */
export function isQuiet(
  conversation: Pick<StoredConversation, "workerOf" | "coordinatorOf">,
  request: Request | undefined,
  handedOut: readonly number[],
): boolean {
  const reports =
    conversation.workerOf !== undefined
      ? request?.byOwner !== true
      : // Core tells Athena how a Lead's work ended. A conversation of its own reports to nobody.
        conversation.coordinatorOf !== undefined && request?.byAgent === true;
  return reports || handedOut.some((since) => since >= (request?.at ?? 0));
}
