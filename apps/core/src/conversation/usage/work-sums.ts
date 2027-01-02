// The sums of the Activity page: which answers a filter lets through, and what they come to in all, over time and by
// group. Nothing here reads a file or the workspace.
import type {
  WorkAsker,
  WorkChoice,
  WorkFilter,
  WorkGroup,
  WorkPage,
  WorkPeriod,
} from "@workstation/protocol";

/** An answer as it is counted, or what one day spent from before answers were written down. */
export type Piece = {
  at: number;
  /** Tokens by model; "" for one that is not known. */
  models: Record<string, number>;
  tokens: number;
  /** Absent for an earlier day. */
  answer?: {
    conversation: number;
    title: string | undefined;
    project: string | undefined;
    projectName: string | undefined;
    by: WorkAsker | undefined;
    failed: boolean;
    /** It has the words searched for. */
    found: boolean;
  };
};

type Field = "project" | "model" | "by";

export const NO_PROJECT = "none";
const EARLIER = "earlier";
/** A usual day is told from no fewer days than these, and no more. */
const USUAL = { least: 3, most: 7 };
/** All time is drawn by weeks once it has more days than this. */
const BY_DAY = 70;

/** The start of a day, some days later or earlier. */
export function dayStart(at: number, later = 0): number {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + later);
  return date.getTime();
}

const LENGTH: Record<Exclude<WorkPeriod, "all">, number> = {
  today: 1,
  week: 7,
  month: 30,
};

/** When a period begins; all time does with what is known. */
export const beginOf = (
  period: WorkPeriod,
  now: number,
  known: number,
): number =>
  period === "all" ? dayStart(known) : dayStart(now, 1 - LENGTH[period]);

/** From when sums are read, so that the time before the period can be compared. */
export const readFrom = (
  period: WorkPeriod,
  now: number,
  known: number,
): number =>
  period === "all"
    ? 0
    : period === "today"
      ? dayStart(now, -USUAL.most)
      : dayStart(beginOf(period, now, known), -LENGTH[period]);

/** What is not known of an earlier day cannot be asked for. */
const asksMore = ({ project, by, failed, q, group, key }: WorkFilter) =>
  project !== undefined ||
  by !== undefined ||
  failed !== undefined ||
  (q ?? "").trim() !== "" ||
  (key !== undefined && (group === "conversation" || group === "by"));

/** What a piece counts for under a filter, leaving one field out; undefined when it is not let through. */
export function counts(
  piece: Piece,
  filter: WorkFilter,
  without?: Field,
): number | undefined {
  const { answer } = piece;
  const { project, model, by, failed } = filter;
  if (answer === undefined) {
    if (
      asksMore(
        without === undefined ? filter : { ...filter, [without]: undefined },
      )
    )
      return undefined;
  } else {
    if (!answer.found) return undefined;
    if (failed !== undefined && !answer.failed) return undefined;
    if (
      without !== "project" &&
      project !== undefined &&
      (answer.project ?? NO_PROJECT) !== project
    )
      return undefined;
    if (without !== "by" && by !== undefined && answer.by !== by)
      return undefined;
  }
  if (without === "model" || model === undefined) return piece.tokens;
  return piece.models[model];
}

/** The groups a piece is in, and what of it counts there. */
export function groupsOf(
  piece: Piece,
  { group, model }: WorkFilter,
  tokens: number,
): WorkChoice[] {
  const { answer } = piece;
  if (group === "day") return [{ key: String(dayStart(piece.at)), tokens }];
  if (group === "model")
    return Object.entries(piece.models)
      .filter(([key]) => model === undefined || key === model)
      .map(([key, part]) => ({ key, tokens: part }));
  if (answer === undefined) return [{ key: EARLIER, tokens }];
  if (group === "by") return [{ key: answer.by ?? "", tokens }];
  if (group === "project")
    return [
      {
        key: answer.project ?? NO_PROJECT,
        ...(answer.projectName === undefined
          ? {}
          : { name: answer.projectName }),
        tokens,
      },
    ];
  return [
    {
      key: String(answer.conversation),
      ...(answer.title === undefined ? {} : { name: answer.title }),
      tokens,
    },
  ];
}

const within = ({ from, to }: WorkFilter, at: number) =>
  at >= (from ?? 0) && at < (to ?? Number.POSITIVE_INFINITY);

function choicesOf(
  pieces: readonly Piece[],
  filter: WorkFilter,
  field: Field,
): WorkChoice[] {
  const found = new Map<string, WorkChoice>();
  for (const piece of pieces) {
    // An earlier day has a model alone.
    if (piece.answer === undefined && field !== "model") continue;
    const tokens = counts(piece, filter, field);
    if (tokens === undefined) continue;
    for (const { key, name, tokens: part } of groupsOf(
      piece,
      // The model chosen holds for the other fields, and not for the list of models.
      {
        ...filter,
        group: field,
        ...(field === "model" ? { model: undefined } : {}),
      },
      tokens,
    )) {
      if (key === "") continue;
      const had = found.get(key);
      if (had === undefined)
        found.set(key, {
          key,
          ...(name === undefined ? {} : { name }),
          tokens: part,
        });
      else had.tokens += part;
    }
  }
  return [...found.values()].sort((a, b) => b.tokens - a.tokens);
}

/** The stretches the line is drawn over. None begins before tokens are known. */
function stretches(
  period: WorkPeriod,
  from: number,
  now: number,
): Pick<WorkPage, "line" | "step"> {
  const line: WorkPage["line"] = [];
  const end = dayStart(now, 1);
  if (period === "today") {
    for (let at = from; at <= now; ) {
      const next = new Date(at);
      next.setHours(next.getHours() + 1);
      line.push({ at, to: next.getTime(), tokens: 0 });
      at = next.getTime();
    }
    return { line, step: "hour" };
  }
  const weeks = period === "all" && dayStart(from, BY_DAY) < end;
  // Counted back from today, so that the last week is a whole one.
  for (let to = end; to > from; ) {
    const at = Math.max(from, dayStart(to - 1, weeks ? -6 : 0));
    line.unshift({ at, to, tokens: 0 });
    to = at;
  }
  return { line, step: weeks ? "week" : "day" };
}

/** What the filtered pieces came to between two moments. */
const sum = (
  pieces: readonly Piece[],
  filter: WorkFilter,
  from: number,
  to: number,
): number =>
  pieces.reduce(
    (all, piece) =>
      piece.at >= from && piece.at < to
        ? all + (counts(piece, filter) ?? 0)
        : all,
    0,
  );

function beforeOf(
  pieces: readonly Piece[],
  filter: WorkFilter,
  now: number,
  known: Known,
): number | undefined {
  const { period } = filter;
  if (period === "all" || filter.failed !== undefined) return undefined;
  if (filter.from !== undefined || filter.to !== undefined) return undefined;
  // The day that counting began is not a whole one.
  const whole = dayStart(asksMore(filter) ? known.answers : known.tokens, 1);
  const today = dayStart(now);
  if (period === "today") {
    let days = 0;
    while (days < USUAL.most && dayStart(now, -days - 1) >= whole) days++;
    if (days < USUAL.least) return undefined;
    return sum(pieces, filter, dayStart(now, -days), today) / days || undefined;
  }
  const length = LENGTH[period];
  const from = dayStart(now, 1 - 2 * length);
  if (from < whole) return undefined;
  // As far into its last day as it is now.
  const to = dayStart(now, -length) + (now - today);
  return sum(pieces, filter, from, to) || undefined;
}

/** From when tokens and answers are known. */
export type Known = { tokens: number; answers: number };

/** The page without `apart`, from pieces of any order that begin at `readFrom`. */
export function pageOf(
  all: readonly Piece[],
  filter: WorkFilter,
  known: Known,
  now: number,
): Omit<WorkPage, "apart"> {
  const first = Math.min(known.tokens, known.answers);
  const from = beginOf(filter.period, now, first);
  const period = all.filter(({ at }) => at >= from);
  const part = period.filter(({ at }) => within(filter, at));
  const { line, step } = stretches(
    filter.period,
    Math.max(from, dayStart(first)),
    now,
  );
  for (const piece of period) {
    const slot = line.findLast(({ at }) => at <= piece.at);
    if (slot !== undefined) slot.tokens += counts(piece, filter) ?? 0;
  }
  const groups = new Map<string, WorkGroup>();
  const total = { tokens: 0, answers: 0, failed: 0 };
  for (const piece of part) {
    const tokens = counts(piece, filter);
    if (tokens === undefined) continue;
    const answers = piece.answer === undefined ? 0 : 1;
    const failed = piece.answer?.failed === true ? 1 : 0;
    total.tokens += tokens;
    total.answers += answers;
    total.failed += failed;
    for (const { key, name, tokens: spent } of groupsOf(
      piece,
      filter,
      tokens,
    )) {
      const group = groups.get(key) ?? {
        ...{ key, tokens: 0, answers: 0, failed: 0 },
        ...(key === EARLIER ? { earlier: true as const } : {}),
      };
      // The newest piece comes first, and has the newest name.
      if (name !== undefined) group.name ??= name;
      group.tokens += spent;
      group.answers += answers;
      group.failed += failed;
      groups.set(key, group);
    }
  }
  const sorted = [...groups.values()].sort((a, b) =>
    filter.group === "day"
      ? Number(b.key) - Number(a.key)
      : b.tokens - a.tokens || b.answers - a.answers,
  );
  const before = beforeOf(all, filter, now, known);
  return {
    ...total,
    ...(from < Math.max(known.tokens, known.answers) || filter.period === "all"
      ? { since: known }
      : {}),
    ...(before === undefined ? {} : { before }),
    line,
    step,
    choices: {
      project: choicesOf(part, filter, "project"),
      model: choicesOf(part, filter, "model"),
      by: choicesOf(part, filter, "by"),
    },
    groups: sorted.slice(0, filter.count),
    more: sorted.length > filter.count,
  };
}

/** Whether an answer is in the filter, and in the group asked for. */
export function isIn(piece: Piece, filter: WorkFilter): boolean {
  const tokens = counts(piece, filter);
  return (
    tokens !== undefined &&
    within(filter, piece.at) &&
    (filter.key === undefined ||
      groupsOf(piece, filter, tokens).some(({ key }) => key === filter.key))
  );
}
