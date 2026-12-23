// Days and times as the calendar uses them: text in the person's own time, "2026-12-23" for a whole day and
// "2026-12-23T09:30" for a moment, so nothing shifts with a time zone.

/** Such as "2026-12-23". */
export type Day = string;
export type Moment = string;

const two = (value: number) => String(value).padStart(2, "0");

export const dayOf = (date: Date): Day =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

export const momentOf = (date: Date): Moment =>
  `${dayOf(date)}T${two(date.getHours())}:${two(date.getMinutes())}`;

/** The day of a day or a moment. */
export const dayIn = (at: string): Day => at.slice(0, 10);
export const isDay = (at: string): boolean => at.length === 10;

/** The day at noon, which no change of the clock moves to another day. */
export function dateOf(day: string): Date {
  const [year = 0, month = 1, date = 1] = dayIn(day).split("-").map(Number);
  return new Date(year, month - 1, date, 12);
}

export function addDays(day: string, days: number): Day {
  const date = dateOf(day);
  date.setDate(date.getDate() + days);
  return dayOf(date);
}

/** The first of the month `months` away. */
export function addMonths(day: string, months: number): Day {
  const date = dateOf(day);
  return dayOf(new Date(date.getFullYear(), date.getMonth() + months, 1, 12));
}

export const daysBetween = (from: string, to: string): number =>
  Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000);

/** The first day of its week; `first` is 0 for Sunday. */
export const weekStart = (day: string, first: number): Day =>
  addDays(day, -((dateOf(day).getDay() - first + 7) % 7));

/** The weeks a month's page shows, each by its first day. */
export function weeksOf(day: string, first: number): Day[] {
  const start = weekStart(`${day.slice(0, 7)}-01`, first);
  const last = addDays(addMonths(day, 1), -1);
  const weeks: Day[] = [];
  for (let at = start; at <= last; at = addDays(at, 7)) weeks.push(at);
  return weeks;
}

/** Minutes since midnight. */
export const minutesOf = (moment: Moment): number =>
  Number(moment.slice(11, 13)) * 60 + Number(moment.slice(14, 16));

/** A day and minutes, which may lie before or after it. */
export function momentAt(day: Day, minutes: number): Moment {
  const days = Math.floor(minutes / 1440);
  const rest = minutes - days * 1440;
  return `${addDays(day, days)}T${two(Math.floor(rest / 60))}:${two(rest % 60)}`;
}

export const minutesBetween = (from: Moment, to: Moment): number =>
  daysBetween(from, to) * 1440 + minutesOf(to) - minutesOf(from);

/** Reads what a studio gives: a day, a moment, or a time with a zone, which becomes the person's own. */
export function read(at: string): string {
  if (/^\d{4}-\d\d-\d\d$/.test(at)) return at;
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(at))
    return at.slice(0, 16);
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) throw new Error(`"${at}" is no date.`);
  return momentOf(date);
}

/** Gives each item the first row in which it touches none before it. `from` and `to` are the first and the last place. */
export function inRows<Item>(
  items: readonly Item[],
  span: (item: Item) => { from: number; to: number },
): { item: Item; row: number }[] {
  const ends: number[] = [];
  return items.map((item) => {
    const { from, to } = span(item);
    const free = ends.findIndex((end) => end < from);
    const row = free === -1 ? ends.length : free;
    ends[row] = to;
    return { item, row };
  });
}

/** Side by side where they overlap: each one's place, and among how many. Takes them by when they start. */
export function sideBySide<Item>(
  items: readonly Item[],
  span: (item: Item) => { from: number; to: number },
): { item: Item; place: number; among: number }[] {
  const out: { item: Item; place: number; among: number }[] = [];
  let group: Item[] = [];
  let end = Number.NEGATIVE_INFINITY;
  const close = () => {
    const rows = inRows(group, (item) => {
      const { from, to } = span(item);
      // One that ends as another starts leaves its place to it.
      return { from, to: to - 0.001 };
    });
    const among = Math.max(0, ...rows.map(({ row }) => row)) + 1;
    out.push(...rows.map(({ item, row }) => ({ item, place: row, among })));
    group = [];
  };
  for (const item of items) {
    const { from, to } = span(item);
    if (from >= end && group.length > 0) close();
    group.push(item);
    end = Math.max(end, to);
  }
  if (group.length > 0) close();
  return out;
}
