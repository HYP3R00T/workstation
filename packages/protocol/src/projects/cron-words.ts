// A cron rule in words, for the common ones: "every day at 08:00 and 17:00", "Mondays at 09:00".

const DAYS = [
  "Sundays",
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
];

const listed = (parts: readonly string[]): string =>
  parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

/** The numbers of a field that only lists some and ranges of them; undefined for steps, names and the rest. */
function numbers(field: string, max: number): number[] | undefined {
  const found: number[] = [];
  for (const part of field.split(",")) {
    const [, from, to] = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(part) ?? [];
    if (from === undefined) return undefined;
    const last = Number(to ?? from);
    if (last > max || last < Number(from)) return undefined;
    for (let at = Number(from); at <= last; at++) found.push(at);
  }
  return [...new Set(found)].sort((a, b) => a - b);
}

/** In words, or undefined for a rule that is clearer as it is. */
export function cronWords(expression: string): string | undefined {
  const fields = expression.trim().split(/\s+/);
  const [minute = "", hour = "", day = "", month = "", weekday = ""] = fields;
  if (fields.length !== 5 || month !== "*") return undefined;
  const minutes = numbers(minute, 59);
  const hours = numbers(hour, 23);
  if (minutes?.length !== 1 || hours === undefined || hours.length > 6)
    return undefined;
  const at = `at ${listed(hours.map((one) => `${String(one).padStart(2, "0")}:${String(minutes[0]).padStart(2, "0")}`))}`;
  if (day !== "*") {
    const days = numbers(day, 31);
    return weekday !== "*" || days === undefined || days.length > 4
      ? undefined
      : `every month on day ${listed(days.map(String))} ${at}`;
  }
  if (weekday === "*") return `every day ${at}`;
  const week = numbers(weekday, 7)?.map((one) => one % 7);
  if (week === undefined) return undefined;
  const days = new Set(week);
  if (days.size === 7) return `every day ${at}`;
  if (days.size === 5 && !days.has(0) && !days.has(6))
    return `on weekdays ${at}`;
  return `${listed([1, 2, 3, 4, 5, 6, 0].filter((one) => days.has(one)).map((one) => DAYS[one] ?? ""))} ${at}`;
}
