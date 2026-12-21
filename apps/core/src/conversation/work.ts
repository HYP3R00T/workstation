// The work ledger: one row per piece of work, so Athena never loses track of what was handed out, who has it and how
// it ended. Rows live in the workspace document beside the Inbox and the questions (Core's pattern for what it
// tracks), and reach every screen with the workspace. Delegation makes rows; a coordinator's report, a worker's end and
// the owner's questions move them along. The design note is docs/discovery/athena-steward.md.
import type {
  OutcomeRow,
  QuestionInfo,
  WorkItem,
  WorkKind,
  WorkOutcome,
  WorkState,
} from "@workstation/protocol";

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

// ---- Outcomes: what sort of work each row was, on which model, and how it went

/** A row's kind from its title, by its words; no model call. Athena or the owner can correct it. */
export function workKind(title: string): WorkKind {
  const text = title.toLowerCase();
  if (
    /\b(fix|bug|broken|error|crash|fail(s|ed|ing)?|regression|wrong)\b/.test(
      text,
    )
  )
    return "bug";
  if (
    /\b(research|investigate|find out|look into|compare|why|explain|review|study|explore|audit|check)\b/.test(
      text,
    )
  )
    return "research";
  if (
    /\b(add|build|implement|create|make|write|refactor|update|change|move|rename|remove|support|ship|port)\b/.test(
      text,
    )
  )
    return "build";
  return "other";
}

const words = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2),
  );

/** Whether two titles name the same task: the same words, mostly (at least 60% shared). */
export function sameTask(a: string, b: string): boolean {
  const left = words(a);
  const right = words(b);
  if (left.size === 0 || right.size === 0) return a.trim() === b.trim();
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared) >= 0.6;
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * The ledger after `row` was added: a finished row of the same task in the same project, ended within a day before it,
 * was not good enough, so its outcome becomes redo.
 */
export function markRedo(
  work: readonly WorkItem[],
  row: WorkItem,
  now: number,
): WorkItem[] {
  return work.map((item) =>
    item.id !== row.id &&
    finished(item.state) &&
    item.outcome !== "redo" &&
    item.projectId === row.projectId &&
    now - item.updatedAt <= DAY &&
    sameTask(item.title, row.title)
      ? { ...item, outcome: "redo" as const }
      : item,
  );
}

/** The outcome a row gets when it ends, unless one was set already. */
export function outcomeOf(
  row: WorkItem,
  next: WorkState,
): WorkOutcome | undefined {
  if (row.outcome !== undefined) return row.outcome;
  if (next === "failed") return "failed";
  if (next === "done") return "good";
  return undefined;
}

/** The finished rows of the last `days` days, by kind and model, most first. */
export function outcomeRollup(
  work: readonly WorkItem[],
  now: number,
  days = 7,
): OutcomeRow[] {
  const rows = new Map<string, OutcomeRow>();
  for (const item of work) {
    if (!finished(item.state) || now - item.updatedAt > days * DAY) continue;
    const kind = item.kind ?? workKind(item.title);
    // Work with no conversation of its own (the owner's, or Athena's by hand) counts under who did it.
    const model = item.model ?? item.owner;
    const key = `${kind} ${model}`;
    const row = rows.get(key) ?? {
      kind,
      model,
      count: 0,
      good: 0,
      ok: 0,
      redo: 0,
      failed: 0,
      tokens: 0,
    };
    row.count++;
    const outcome =
      item.outcome ?? (item.state === "failed" ? "failed" : "good");
    row[outcome]++;
    row.tokens += item.tokens ?? 0;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.count - a.count);
}

/** The rollup as one line for the briefing; empty when nothing finished. */
export function rollupLine(rows: readonly OutcomeRow[]): string {
  if (rows.length === 0) return "";
  const parts = rows.slice(0, 6).map((row) => {
    const how = (["good", "ok", "redo", "failed"] as const)
      .filter((key) => row[key] > 0)
      .map((key) => `${row[key]} ${key}`)
      .join(", ");
    return `${row.kind} on ${row.model}: ${row.count} (${how})`;
  });
  return `Last 7 days of work, by kind and model: ${parts.join("; ")}.`;
}
