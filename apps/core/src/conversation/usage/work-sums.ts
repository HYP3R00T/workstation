// The sums of the Activity page: which answers a filter lets through, and what they come to in all, over time and by
// group. Nothing here reads a file or the workspace.
import type {
  WorkAnswer,
  WorkAsker,
  WorkChoice,
  WorkFilter,
  WorkGroup,
  WorkGrouping,
  WorkPage,
  WorkPeriod,
} from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";

/** An answer as it is counted, or what one day spent from before answers were written down. */
export type Piece = {
  at: number;
  /** By model and account; "" for one that is not known. */
  parts: WorkAnswer["ran"];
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

type Field = "project" | "model" | "account" | "by";

export const NO_PROJECT = "none";
export const EARLIER = "earlier";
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
  const { project, model, account, by, failed } = filter;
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
  const chosen = {
    model: without === "model" ? undefined : model,
    account: without === "account" ? undefined : account,
  };
  if (chosen.model === undefined && chosen.account === undefined)
    return piece.tokens;
  const parts = partsOf(piece, chosen);
  return parts.length === 0 ? undefined : spentOn(parts);
}

const spentOn = (parts: Piece["parts"]): number =>
  parts.reduce((sum, { tokens }) => sum + tokens, 0);

/** What of a piece ran on the model and the account asked for. */
export const partsOf = (
  { parts }: Piece,
  {
    model,
    account,
  }: { model?: string | undefined; account?: string | undefined },
): Piece["parts"] =>
  parts.filter(
    (part) =>
      (model === undefined || part.model === model) &&
      (account === undefined || part.account === account),
  );

/** One choice for each of a name, with what was spent on all of them. */
export function summed(choices: readonly WorkChoice[]): WorkChoice[] {
  const found = new Map<string, WorkChoice>();
  for (const choice of choices) {
    const had = found.get(choice.key);
    if (had === undefined) found.set(choice.key, { ...choice });
    else {
      // The newest piece comes first, and has the newest name.
      if (choice.name !== undefined) had.name ??= choice.name;
      had.tokens += choice.tokens;
    }
  }
  return [...found.values()].sort((a, b) => b.tokens - a.tokens);
}

/** The groups a piece is in, and what of it counts there. */
export function groupsOf(
  piece: Piece,
  filter: WorkFilter,
  tokens: number,
): WorkChoice[] {
  const { answer } = piece;
  const { group } = filter;
  if (group === "day") return [{ key: String(dayStart(piece.at)), tokens }];
  if (group === "model" || group === "account")
    return summed(
      partsOf(piece, filter).map((part) => ({
        key: part[group],
        tokens: part.tokens,
      })),
    );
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
  return summed(
    pieces.flatMap((piece) => {
      // An earlier day has a model alone.
      if (
        piece.answer === undefined &&
        field !== "model" &&
        field !== "account"
      )
        return [];
      const tokens = counts(piece, filter, field);
      if (tokens === undefined) return [];
      // What is chosen holds for the other lists, and not for its own.
      const of = { ...filter, group: field };
      if (field === "model" || field === "account") of[field] = undefined;
      // Nobody's part cannot be chosen. It is among the accounts all the same, so that they come to the total.
      return groupsOf(piece, of, tokens).filter(
        ({ key }) => key !== "" || field === "account",
      );
    }),
  );
}

/** What the line is coloured by: conversations and days are too many, and take their project's. */
const layerOf = (group: WorkGrouping): WorkGrouping =>
  group === "conversation" || group === "day" ? "project" : group;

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
      line.push({ at, to: next.getTime(), tokens: 0, parts: [] });
      at = next.getTime();
    }
    return { line, step: "hour" };
  }
  const weeks = period === "all" && dayStart(from, BY_DAY) < end;
  // Counted back from today, so that the last week is a whole one.
  for (let to = end; to > from; ) {
    const at = Math.max(from, dayStart(to - 1, weeks ? -6 : 0));
    line.unshift({ at, to, tokens: 0, parts: [] });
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
  const layered = { ...filter, group: layerOf(filter.group) };
  const layers: WorkChoice[] = [];
  for (const piece of period) {
    const slot = line.findLast(({ at }) => at <= piece.at);
    const tokens = counts(piece, filter);
    if (slot === undefined || tokens === undefined) continue;
    slot.tokens += tokens;
    const parts = groupsOf(piece, layered, tokens);
    for (const one of parts) {
      slot.parts.push(one);
      layers.push(one);
    }
  }
  // The same few for each stretch, whose names are in the layers.
  for (const slot of line)
    slot.parts = summed(slot.parts.map(({ key, tokens }) => ({ key, tokens })));
  const groups = new Map<string, WorkGroup>();
  const projects = new Map<string, WorkChoice[]>();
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
      if (
        (filter.group === "day" || filter.group === "conversation") &&
        piece.answer !== undefined
      )
        projects.set(key, [
          ...(projects.get(key) ?? []),
          ...groupsOf(piece, layered, tokens),
        ]);
    }
  }
  const sorted = [...groups.values()].sort((a, b) =>
    filter.group === "day"
      ? Number(b.key) - Number(a.key)
      : b.tokens - a.tokens || b.answers - a.answers,
  );
  const before = beforeOf(all, filter, now, known);
  return {
    filter,
    ...total,
    ...(from < Math.max(known.tokens, known.answers) || filter.period === "all"
      ? { since: known }
      : {}),
    ...(before === undefined ? {} : { before }),
    line,
    layers: summed(layers),
    step,
    choices: {
      project: choicesOf(part, filter, "project"),
      model: choicesOf(part, filter, "model"),
      account: choicesOf(part, filter, "account"),
      by: choicesOf(part, filter, "by"),
    },
    groups: sorted.slice(0, filter.count).map((group) => {
      const within = projects.get(group.key);
      return within === undefined
        ? group
        : {
            ...group,
            projects: summed(within)
              .slice(0, 3)
              .map(({ key, name }) => ({ key, ...given({ name }) })),
          };
    }),
    left: Math.max(0, sorted.length - filter.count),
  };
}

/** What of a piece is in the filter and in the group asked for; undefined when none of it is. */
export function spentIn(piece: Piece, filter: WorkFilter): number | undefined {
  const tokens = counts(piece, filter);
  if (tokens === undefined || !within(filter, piece.at)) return undefined;
  return filter.key === undefined
    ? tokens
    : groupsOf(piece, filter, tokens).find(({ key }) => key === filter.key)
        ?.tokens;
}
