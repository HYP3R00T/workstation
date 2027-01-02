// How the Activity page says numbers, times and who asked.
import type {
  RecordEntry,
  WorkAsker,
  WorkPage,
  WorkPeriod,
} from "@workstation/protocol";

const compact = new Intl.NumberFormat(undefined, { notation: "compact" });

/** "749K", "4.2M": tokens, in few letters. */
export const tokensText = (count: number): string => compact.format(count);

/** A part of all in percent; "<1%" for less than one. */
export function shareText(part: number, all: number): string {
  const share = all === 0 ? 0 : (part / all) * 100;
  return share > 0 && share < 1 ? "<1%" : `${Math.round(share)}%`;
}

/** "3 days", "5 hours", "12 minutes": how long the computer is on. */
export function forHow(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  const [count, unit] =
    minutes >= 2 * 24 * 60
      ? [Math.floor(minutes / (24 * 60)), "day"]
      : minutes >= 120
        ? [Math.floor(minutes / 60), "hour"]
        : [minutes, "minute"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** Who asked, as a choice and a group. */
export const ASKER: Record<WorkAsker, string> = {
  you: "You",
  athena: "Athena",
  lead: "Lead",
  agent: "Another agent",
  schedule: "Schedule",
  studio: "Studio",
  workstation: "Workstation",
};

/** The same in a sentence: "The Lead handed it out". */
export const ASKED: Record<WorkAsker, string> = {
  you: "You asked",
  athena: "Athena handed it out",
  lead: "The Lead handed it out",
  agent: "Another agent handed it out",
  schedule: "A schedule started it",
  studio: "A studio started it",
  workstation: "Workstation started it",
};

const sameDay = (a: number, b: number) =>
  new Date(a).toDateString() === new Date(b).toDateString();

export const timeText = (at: number): string =>
  new Date(at).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });

export const dateText = (at: number): string =>
  new Date(at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

/** "Today", "Yesterday" or "Tue, Jan 5". */
export function dayText(at: number, now: number): string {
  if (sameDay(at, now)) return "Today";
  const before = new Date(now);
  before.setDate(before.getDate() - 1);
  if (sameDay(at, before.getTime())) return "Yesterday";
  return new Date(at).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** The time today, with the day before it on another day. */
export const whenText = (at: number, now: number): string =>
  sameDay(at, now) ? timeText(at) : `${dayText(at, now)}, ${timeText(at)}`;

/** One point of the line: an hour, a day or a week. */
export const partText = (
  { at, to }: { at: number; to: number },
  step: WorkPage["step"],
  now: number,
): string =>
  step === "hour"
    ? `${timeText(at)} to ${timeText(to)}`
    : step === "day"
      ? dayText(at, now)
      : `Week of ${dateText(at)}`;

const EARLIER: Partial<Record<WorkPeriod, string>> = {
  week: "the 7 days before",
  month: "the 30 days before",
};

/** The period against the same time before, or today against a usual day; nothing where that is not known. */
export function comparison(
  period: WorkPeriod,
  tokens: number,
  before: number | undefined,
): string | undefined {
  if (before === undefined || before <= 0) return undefined;
  if (period === "today") return `A usual day is ${tokensText(before)}`;
  const earlier = EARLIER[period];
  if (earlier === undefined) return undefined;
  const percent = Math.round(((tokens - before) / before) * 100);
  return percent === 0
    ? `As much as ${earlier}`
    : `${Math.abs(percent)}% ${percent < 0 ? "less" : "more"} than ${earlier}`;
}

/** An SVG path through all points, smooth, which never goes past one. Points are [x, y], from left to right. */
export function curve(points: readonly (readonly [number, number])[]): string {
  const [first] = points;
  if (first === undefined) return "";
  const slopes = points.map(([x, y], i) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    if (before === undefined || after === undefined) return 0;
    const a = (y - before[1]) / (x - before[0]);
    const b = (after[1] - y) / (after[0] - x);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  const at = (value: number) => Number(value.toFixed(2));
  return points
    .map(([x, y], i) => {
      const last = points[i - 1];
      if (last === undefined) return `M${at(x)} ${at(y)}`;
      const third = (x - last[0]) / 3;
      return `C${at(last[0] + third)} ${at(last[1] + (slopes[i - 1] ?? 0) * third)} ${at(x - third)} ${at(y - (slopes[i] ?? 0) * third)} ${at(x)} ${at(y)}`;
    })
    .join("");
}

/**
 * How a line of the record ended, where that is not simply done. The yes is the one that let it run, which says nothing
 * of what it did then: a hook with the owner's yes may have refused something. One older than the record is not claimed.
 */
export function endOf({ kind, outcome, yes, times }: RecordEntry): string {
  if (kind === "yes") return "you said yes";
  if (kind === "no") return "you said no";
  return [
    times === undefined ? undefined : `${times} times`,
    outcome === undefined || outcome === "done" ? undefined : outcome,
    yes?.at === undefined ? undefined : "allowed by you",
  ]
    .filter(Boolean)
    .join(", ");
}
