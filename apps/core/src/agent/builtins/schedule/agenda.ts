// What the next days hold: each schedule's runs, those of today that are over, and the dates studios told of. Pure.
import type { AgendaItem, Schedule } from "@workstation/protocol";
import type { StudioDate } from "@workstation/studio-api";
import { isEvent } from "./events.ts";
import { nextDue } from "./next.ts";
import { leftOf } from "./runs.ts";

const startOfDay = (at: number, later = 0): number => {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  // By the calendar, as a day the clocks change is not 24 hours.
  day.setDate(day.getDate() + later);
  return day.getTime();
};

/** The runs to come before `end`, at most one a day: one that runs every ten minutes is one thing to know. */
function runsOf(item: Schedule, end: number): number[] {
  const runs: number[] = [];
  let at = item.nextAt;
  const left = leftOf(item);
  while (
    at !== undefined &&
    at < end &&
    at <= left.until &&
    runs.length < left.runs
  ) {
    runs.push(at);
    if (item.when.kind === "once") break;
    at = nextDue(item.when, startOfDay(at, 1) - 1, item.createdAt);
  }
  return runs;
}

export function agendaOf({
  schedules,
  projectOf,
  dates,
  now,
  days,
}: {
  schedules: readonly Schedule[];
  /** The project a schedule works in. */
  projectOf: (schedule: Schedule) => string | undefined;
  dates: readonly (StudioDate & { studio: string; projectId?: string })[];
  now: number;
  days: number;
}): AgendaItem[] {
  const today = startOfDay(now);
  const end = startOfDay(now, days);
  const items: AgendaItem[] = [];
  for (const item of schedules) {
    const projectId = projectOf(item);
    const base = {
      title: item.title ?? item.prompt.split("\n", 1)[0] ?? "",
      open: "#/schedules",
      ...(projectId === undefined ? {} : { projectId }),
    };
    const last = item.runs?.find(
      ({ at, manual, skipped }) =>
        at >= today && !manual && skipped === undefined,
    );
    if (last !== undefined)
      items.push({
        ...base,
        at: last.at,
        state: last.status === "failed" ? "attention" : "done",
      });
    if (item.enabled && item.done !== true && !isEvent(item.when))
      for (const at of runsOf(item, end))
        items.push({ ...base, at, state: "planned" });
  }
  for (const { studio, projectId, ...date } of dates)
    if (date.at >= today && date.at < end)
      items.push({
        at: date.at,
        ...(date.allDay ? { allDay: true as const } : {}),
        title: date.title,
        state: date.done ? "done" : date.attention ? "attention" : "planned",
        open: `#/studios/${encodeURIComponent(studio)}/${encodeURIComponent(date.screen ?? "")}`,
        ...(projectId === undefined ? {} : { projectId }),
      });
  const order = ({ at, allDay }: AgendaItem) => (allDay ? startOfDay(at) : at);
  return items.sort((a, b) => order(a) - order(b));
}
