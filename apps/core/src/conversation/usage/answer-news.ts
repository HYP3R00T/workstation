// Whether a finished answer is news for the owner. One piece of work can take the answers of Athena, a Lead and several
// workers, and only the last of them says what was done: the others are quiet.
import type { Item, WakeReason } from "@workstation/protocol";
import type { StoredConversation } from "../workspace/workspace.ts";

/** What wakes an agent about work it has already, and asks nothing new of it. */
const ABOUT_WORK = new Set(["worker_report", "worker_message", "notice"]);

const ASKED_BY: Partial<Record<WakeReason, Request["by"]>> = {
  owner_message: "owner",
  delegation: "agent",
  schedule: "schedule",
};

type Request = {
  /** Who asked. */
  by: "owner" | "agent" | "schedule" | "other";
  /** When the work on it began, in milliseconds since the epoch. */
  at: number;
};

/** Whether an item asks for something new, and is not about work there is already. */
export const asksAnew = (item: Item): boolean =>
  // A project's update is one of its own for Athena: other projects' work does not hold its news back.
  (item.kind === "note" && item.projectUpdate !== undefined) ||
  (item.kind === "user" && !ABOUT_WORK.has(item.from?.wake ?? ""));

/** What was said last on a request, before anything else was asked: the words after the work it handed out. */
export function answerTo(items: readonly Item[], asked: Item): string {
  const next = items.find((item) => item.id > asked.id && asksAnew(item));
  const answer = items.findLast(
    (item) =>
      item.kind === "assistant" &&
      item.id > asked.id &&
      (next === undefined || item.id < next.id),
  );
  return answer?.kind !== "assistant"
    ? ""
    : answer.blocks
        .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
        .join("\n")
        .trim();
}

/** What the newest answer in a page of items, oldest first, works on; undefined when it is further back. */
export function requestOf(items: readonly Item[]): Request | undefined {
  const index = items.findLastIndex(asksAnew);
  const item = items[index];
  if (item === undefined) return undefined;
  const wake =
    item.kind === "user" ? (item.from?.wake ?? "owner_message") : "notice";
  const first = items
    .slice(index)
    .find((next) => next.kind === "assistant" && next.workStartedAt);
  return {
    by: ASKED_BY[wake] ?? "other",
    at: (first?.kind === "assistant" ? first.workStartedAt : undefined) ?? 0,
  };
}

type Reporter = Pick<
  StoredConversation,
  "workerOf" | "coordinatorOf" | "sectionId" | "delegatedBy" | "agent"
>;

/** Whether it is a specialist of `athena`: an agent with a lasting conversation outside every project. */
export const isSpecialist = (
  conversation: Reporter,
  athena: number | undefined,
): boolean =>
  conversation.agent !== undefined &&
  conversation.workerOf === undefined &&
  conversation.sectionId === undefined &&
  conversation.delegatedBy !== undefined &&
  conversation.delegatedBy === athena;

/** Whether the owner need not hear of an answer because the agent that asked for it is told, and goes on from there. */
export function reports(
  conversation: Reporter,
  request: Request | undefined,
  athena: number | undefined,
): boolean {
  if (conversation.workerOf !== undefined) return request?.by !== "owner";
  if (request?.by === "schedule") return isSpecialist(conversation, athena);
  // Core tells Athena how the work of a Lead, or of a conversation outside every project, ended.
  return (
    request?.by === "agent" &&
    (conversation.coordinatorOf !== undefined ||
      (conversation.sectionId === undefined &&
        conversation.delegatedBy !== undefined &&
        conversation.delegatedBy === athena))
  );
}

/** Whether work handed out for the same request still runs. `handedOut` is when each piece that still runs began. */
export const waits = (
  request: Request | undefined,
  handedOut: readonly number[],
): boolean => handedOut.some((since) => since >= (request?.at ?? 0));
