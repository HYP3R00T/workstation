// A list in the prompt that stays short however much there is: what comes first gets a line, more is only named, and
// the rest is only counted. An agent finds those with the `abilities` tool.

/** About a thousand tokens of lines, and three hundred of names. */
const LINES = 4_000;
const NAMES = 1_200;

type Short<Item> = {
  /** Those with a line of their own. */
  lines: Item[];
  /** What to say of the others; undefined when there are none. */
  rest: string | undefined;
  /** The names of those that are only counted. */
  left: string[];
};

export function shortList<Item extends { name: string }>(
  items: readonly Item[],
  line: (item: Item) => string,
  what: string,
  room: number = LINES,
): Short<Item> {
  let used = 0;
  const lines: Item[] = [];
  for (const item of items) {
    used += line(item).length + 1;
    if (used > room && lines.length > 0) break;
    lines.push(item);
  }
  const others = items.slice(lines.length).map(({ name }) => name);
  if (others.length === 0) return { lines, rest: undefined, left: [] };
  const { named, left } = fewNames(others, Math.min(NAMES, room));
  return {
    lines,
    rest: `${others.length} more ${what}: ${named}. Find the one for a job with \`abilities\`.`,
    left,
  };
}

/** The names that fit, and how many more there are. */
export function fewNames(
  names: readonly string[],
  room: number = NAMES,
): { named: string; left: string[] } {
  let used = 0;
  const fit = names.filter((name) => {
    used += name.length + 2;
    return used <= room;
  });
  const left = names.slice(fit.length);
  return {
    named: [
      ...fit,
      ...(left.length === 0 ? [] : [`and ${left.length} others`]),
    ].join(", "),
    left,
  };
}
