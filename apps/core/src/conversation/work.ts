// The work ledger: one row per piece of work, so Athena never loses track of what was handed out, who has it and how
// it ended. Rows live in the workspace document beside the Inbox and the questions (Core's pattern for what it
// tracks), and reach every screen with the workspace. Delegation makes rows; a coordinator's report, a worker's end and
// the owner's questions move them along. The design note is docs/discovery/athena-steward.md.
import type { QuestionInfo, WorkItem, WorkState } from "@workstation/protocol";

/** Finished rows kept, newest first; open rows are always kept. */
const FINISHED_KEEP = 200;

const finished = (state: WorkState) => state === "done" || state === "failed";

/** The title of a row from a task's text: its first line, cut to fit. */
export function workTitle(task: string): string {
  const line = task.trim().split("\n")[0]?.trim() ?? "";
  return line.length > 100 ? `${line.slice(0, 99)}…` : line || "Work";
}

/** The ledger with `item` added, or the row it replaces by id; trimmed to the open rows and the newest finished. */
export function putWork(work: readonly WorkItem[], item: WorkItem): WorkItem[] {
  const rest = work.filter((row) => row.id !== item.id);
  const next = [item, ...rest];
  const open = next.filter((row) => !finished(row.state));
  const done = next
    .filter((row) => finished(row.state))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, FINISHED_KEEP);
  return [...open, ...done];
}

/** The row a handoff belongs to. */
export function workByHandoff(
  work: readonly WorkItem[],
  handoff: string,
): WorkItem | undefined {
  return work.find((row) => row.handoffs?.includes(handoff));
}

/**
 * The ledger as the screens and the briefing show it: a running row whose handoff or conversation has a question
 * waiting for the owner reads `waiting_on_owner`. Open rows first, newest first, then the finished ones.
 */
export function workView(
  work: readonly WorkItem[],
  questions: readonly QuestionInfo[],
): WorkItem[] {
  const waiting = questions.filter((item) => item.state !== "resolved");
  const asks = (row: WorkItem) =>
    waiting.some(
      (item) =>
        (item.handoff !== undefined &&
          row.handoffs?.includes(item.handoff) === true) ||
        (row.conversationId !== undefined &&
          (item.conversationId === row.conversationId ||
            item.worker?.conversationId === row.conversationId)),
    );
  const shown = work.map((row) =>
    (row.state === "running" || row.state === "queued") && asks(row)
      ? { ...row, state: "waiting_on_owner" as const }
      : row,
  );
  const byTime = (a: WorkItem, b: WorkItem) => b.updatedAt - a.updatedAt;
  return [
    ...shown.filter((row) => !finished(row.state)).sort(byTime),
    ...shown.filter((row) => finished(row.state)).sort(byTime),
  ];
}
