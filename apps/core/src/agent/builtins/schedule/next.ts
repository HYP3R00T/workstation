// When a schedule is next due. Pure: a time rule, a starting point and an anchor in, the next time out.
import { cronWords, type ScheduleWhen } from "@workstation/protocol";

import { isEvent, lookEvery } from "./events.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export class CronError extends Error {}

type Field = { any: boolean; values: ReadonlySet<number> };
export type Cron = {
  minute: Field;
  hour: Field;
  dayOfMonth: Field;
  month: Field;
  dayOfWeek: Field;
};

const RANGES: readonly [name: string, min: number, max: number][] = [
  ["minute", 0, 59],
  ["hour", 0, 23],
  ["day of month", 1, 31],
  ["month", 1, 12],
  ["day of week", 0, 7],
];

function parseField(source: string, [name, min, max]: (typeof RANGES)[number]) {
  const values = new Set<number>();
  for (const part of source.split(",")) {
    const [rangeText = "", stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1)
      throw new CronError(`Bad step in the ${name} field: "${part}".`);
    let low: number;
    let high: number;
    if (rangeText === "*") {
      low = min;
      high = max;
    } else {
      const [from = "", to] = rangeText.split("-");
      low = Number(from);
      high =
        to === undefined ? (stepText === undefined ? low : max) : Number(to);
      if (from === "" || !Number.isInteger(low) || !Number.isInteger(high))
        throw new CronError(`Bad value in the ${name} field: "${part}".`);
    }
    if (low < min || high > max || low > high)
      throw new CronError(
        `The ${name} field takes ${min} to ${max}; got "${part}".`,
      );
    for (let value = low; value <= high; value += step) values.add(value);
  }
  return { any: source === "*" || source.startsWith("*/"), values };
}

/** Five fields: minute hour day-of-month month day-of-week. `*`, lists, ranges and steps; Sunday is 0 or 7. */
export function parseCron(expression: string): Cron {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5)
    throw new CronError(
      "A cron expression has five fields: minute hour day-of-month month day-of-week.",
    );
  const field = (index: number): Field =>
    parseField(parts[index] ?? "", RANGES[index] as (typeof RANGES)[number]);
  const minute = field(0);
  const hour = field(1);
  const dayOfMonth = field(2);
  const month = field(3);
  const dayOfWeek = field(4);
  if (dayOfWeek.values.has(7))
    dayOfWeek.values = new Set([...dayOfWeek.values].map((day) => day % 7));
  return { minute, hour, dayOfMonth, month, dayOfWeek };
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Whether the zone name is one this runtime knows. */
function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The wall clock in a zone at an instant. */
function wallClock(at: number, zone: string | undefined) {
  const key = zone ?? "";
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat("en-US", {
      ...(zone === undefined ? {} : { timeZone: zone }),
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
    });
    formatters.set(key, formatter);
  }
  const out: Record<string, string> = {};
  for (const part of formatter.formatToParts(at)) out[part.type] = part.value;
  return {
    minute: Number(out.minute),
    hour: Number(out.hour),
    day: Number(out.day),
    month: Number(out.month),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
      out.weekday ?? "",
    ),
  };
}

/** The first minute after `after` the expression matches, in the zone; undefined when none within four years. */
export function nextCron(
  cron: Cron,
  after: number,
  zone?: string,
): number | undefined {
  let time = Math.floor(after / MINUTE) * MINUTE + MINUTE;
  const limit = after + 4 * 366 * 24 * HOUR;
  while (time <= limit) {
    const clock = wallClock(time, zone);
    // Day of month and day of week: when both are restricted, either one matching is enough.
    const dom = cron.dayOfMonth.values.has(clock.day);
    const dow = cron.dayOfWeek.values.has(clock.weekday);
    const dayOk =
      cron.dayOfMonth.any || cron.dayOfWeek.any
        ? (cron.dayOfMonth.any || dom) && (cron.dayOfWeek.any || dow)
        : dom || dow;
    if (!cron.month.values.has(clock.month) || !dayOk) {
      // Jump to the next local midnight, by way of 23:00: a day the clocks go forward is an hour short.
      const left = 24 * 60 - (clock.hour * 60 + clock.minute);
      time += (left > 60 ? left - 60 : left) * MINUTE;
    } else if (!cron.hour.values.has(clock.hour)) {
      time += (60 - clock.minute) * MINUTE;
    } else if (!cron.minute.values.has(clock.minute)) {
      time += MINUTE;
    } else return time;
  }
  return undefined;
}

/** Checks a rule can be scheduled; throws a message the owner or model can read. */
export function checkWhen(when: ScheduleWhen, now: number): void {
  if (when.kind === "once" && when.at <= now - MINUTE)
    throw new CronError("That time has already passed.");
  if (when.kind === "cron") {
    parseCron(when.expression);
    if (when.timezone !== undefined && !validZone(when.timezone))
      throw new CronError(`Unknown time zone "${when.timezone}".`);
  }
}

/**
 * When Core next acts on the rule: a run, or for an event the next look. The next time the rule is due after `after`. A one-off is due at its time (even if that is past, so it fires late);
 * an `every` rule counts from the anchor, the time it was made.
 */
export function nextDue(
  when: ScheduleWhen,
  after: number,
  anchor: number,
): number | undefined {
  if (when.kind === "once") return when.at;
  if (isEvent(when)) return after + lookEvery(when);
  if (when.kind === "every") {
    const step = when.amount * (when.unit === "hours" ? HOUR : MINUTE);
    return anchor + (Math.floor((after - anchor) / step) + 1) * step;
  }
  return nextCron(parseCron(when.expression), after, when.timezone);
}

/** A rule in words for lists, such as "every 2 hours" or "cron 0 9 * * 1-5". */
export function describeWhen(when: ScheduleWhen): string {
  if (when.kind === "once") return `once at ${new Date(when.at).toISOString()}`;
  if (when.kind === "every")
    return `every ${when.amount === 1 ? "" : `${when.amount} `}${when.unit.slice(0, -1)}${when.amount === 1 ? "" : "s"}`;
  if (when.kind === "file")
    return `on a new file in ${when.folder}${when.match === undefined ? "" : ` like ${when.match}`}`;
  if (when.kind === "github")
    return `on GitHub: a new ${when.event} in project ${when.projectId}`;
  if (when.kind === "mail")
    return `on new mail${when.match === undefined ? "" : ` like ${when.match}`}`;
  return `${cronWords(when.expression) ?? `cron ${when.expression}`}${when.timezone === undefined ? "" : ` (${when.timezone})`}`;
}
