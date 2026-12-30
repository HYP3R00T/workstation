// A schedule's record of its runs, those it left out among them, and when it has run for the last time.
import type {
  Schedule,
  ScheduleRun,
  ScheduleWhen,
  UpdateSchedule,
} from "@workstation/protocol";
import { isEvent } from "./events.ts";

/** Runs kept per schedule, besides the notes of those left out. */
export const RUNS_KEPT = 10;

export function addRun(item: Schedule, run: ScheduleRun): void {
  let real = 0;
  item.runs = [run, ...(item.runs ?? [])].filter(({ skipped }) => {
    if (skipped === undefined) real += 1;
    return real <= RUNS_KEPT;
  });
}

/** The newest run that did something. */
const lastRun = (item: Schedule): ScheduleRun | undefined =>
  item.runs?.find((run) => run.skipped === undefined);

/** Whether its last run still works, as `works` says of a run's conversation. */
export function stillWorks(
  item: Schedule,
  works: (conversationId: number, run: ScheduleRun) => boolean,
): boolean {
  const run = lastRun(item);
  return run?.conversationId !== undefined && works(run.conversationId, run);
}

/** Notes that a run was left out. Several in a row are one line, so that they do not push the real runs out. */
export function addSkip(item: Schedule, at: number, why: string): void {
  const [newest, ...rest] = item.runs ?? [];
  if (newest?.skipped !== undefined)
    item.runs = [
      { ...newest, at, skipped: why, times: (newest.times ?? 1) + 1 },
      ...rest,
    ];
  // An earlier version reads the status alone, and `queued` says that it waited.
  else addRun(item, { at, status: "queued", skipped: why });
}

/**
 * Notes that the answer in a conversation ended, on each of these schedules' runs there. One that waits for work it
 * handed out goes on, unless it failed. Returns those it was for.
 */
export function endRuns<T extends Schedule>(
  items: readonly T[],
  conversationId: number,
  at: number,
  error: string | undefined,
  waits: (run: ScheduleRun) => boolean,
): T[] {
  return items.filter((item) => {
    const open = (item.runs ?? []).filter(
      (run) =>
        run.conversationId === conversationId &&
        run.endedAt === undefined &&
        run.status !== "failed" &&
        (error !== undefined || !waits(run)),
    );
    for (const run of open) run.endedAt = at;
    const [newest] = open;
    if (newest !== undefined && error !== undefined)
      Object.assign(newest, { status: "failed", error });
    return newest !== undefined;
  });
}

/** Why it does not run again, when its end has come. `next` is its next run, or for an event now. */
export function overBecause(
  item: Pick<Schedule, "ends" | "ran">,
  next: number,
): string | undefined {
  const { ends } = item;
  if (ends === undefined) return undefined;
  if (ends.kind === "date")
    return next > ends.at ? "Its end date has come." : undefined;
  if ((item.ran ?? 0) < ends.count) return undefined;
  return ends.count === 1
    ? "It ran once, as planned."
    : `It ran ${ends.count} times, as planned.`;
}

/** The end a change leaves a schedule with, and how many runs count towards it. */
export function endsAfter(
  item: Schedule,
  patch: UpdateSchedule,
  when: ScheduleWhen,
): { ends?: Schedule["ends"]; ran?: number | undefined } {
  const ends = patch.ends === undefined ? item.ends : patch.ends;
  if (ends === null || ends === undefined || when.kind === "once") return {};
  const same = JSON.stringify(ends) === JSON.stringify(item.ends);
  // Switched on again after its end, it starts over.
  const over = item.ended !== undefined && patch.enabled === true;
  return { ends, ran: same && !over ? item.ran : undefined };
}

/** The last moment it may run, and how many runs are left; for showing what is planned. */
export function leftOf(item: Schedule): { until: number; runs: number } {
  const { ends, ran = 0 } = item;
  return {
    until: ends?.kind === "date" ? ends.at : Number.POSITIVE_INFINITY,
    runs:
      ends?.kind === "runs" && !isEvent(item.when)
        ? Math.max(0, ends.count - ran)
        : Number.POSITIVE_INFINITY,
  };
}
