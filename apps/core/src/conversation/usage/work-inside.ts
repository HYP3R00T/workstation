// What an opened group of the Activity page is made of, which differs with what it is: a project has conversations, a model
// the accounts it ran on, a schedule its runs. Only sums, like work-sums.ts.
import type {
  WorkAsker,
  WorkChoice,
  WorkFilter,
  WorkInside,
  WorkSection,
  WorkTalk,
} from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import {
  dayStart,
  EARLIER,
  NO_PROJECT,
  type Piece,
  partsOf,
  spentIn,
  summed,
} from "./work-sums.ts";

/** How many rows of one list are sent. */
const MOST = 200;

/** A piece with what of it is in the group. */
type Within<T extends Piece> = { piece: T; tokens: number };

/** An answer as its conversation's row needs it. */
export type Answered = Piece & {
  answer: NonNullable<Piece["answer"]>;
  ms: number | undefined;
  outcome: WorkTalk["outcome"];
  text: string | undefined;
  schedule: string | undefined;
};

/** Who hands work out to others, for which the projects say more than the conversations. */
const HANDS_OUT: readonly WorkAsker[] = ["athena", "lead", "agent"];

const inGroup = <T extends Piece>(
  pieces: readonly T[],
  filter: WorkFilter,
): Within<T>[] =>
  pieces.flatMap((piece) => {
    const tokens = spentIn(piece, filter);
    return tokens === undefined ? [] : [{ piece, tokens }];
  });

/** The filter with what the group is taken as chosen too, where that is a model or an account. */
const narrowed = (filter: WorkFilter): WorkFilter =>
  filter.group === "model" || filter.group === "account"
    ? { ...filter, [filter.group]: filter.key }
    : filter;

const cut = <T>(rows: readonly T[]) => ({
  rows: rows.slice(0, MOST),
  left: Math.max(0, rows.length - MOST),
});

/** `done` are answers of any order, `days` what was spent before they were kept. */
export function insideOf(
  done: readonly Answered[],
  days: readonly Piece[],
  filter: WorkFilter,
  isOpen: (conversation: number) => boolean,
): WorkInside {
  const found = inGroup(done, filter).sort((a, b) => b.piece.at - a.piece.at);
  const timed = found.flatMap(({ piece }) => piece.ms ?? []);
  const different = (of: (piece: Answered) => unknown) =>
    new Set(found.map(({ piece }) => of(piece))).size;
  const [most] = spentOn(found, filter, "model");
  return {
    answers: found.length,
    failed: found.filter(({ piece }) => piece.answer.failed).length,
    tokens: found.reduce((sum, { tokens }) => sum + tokens, 0),
    ms: timed.reduce((sum, ms) => sum + ms, 0),
    timed: timed.length,
    conversations: different(({ answer }) => answer.conversation),
    days: different(({ at }) => dayStart(at)),
    projects: different(({ answer }) => answer.project),
    first: found.at(-1)?.piece.at ?? 0,
    last: found[0]?.piece.at ?? 0,
    ...given({ model: most?.key || undefined }),
    sections: sectionsOf(found, inGroup(days, filter), filter, isOpen),
  };
}

function sectionsOf(
  found: readonly Within<Answered>[],
  days: readonly Within<Piece>[],
  filter: WorkFilter,
  isOpen: (conversation: number) => boolean,
): WorkSection[] {
  const { group, key } = filter;
  const all = [...found, ...days];
  const shares = (kind: "project" | "model" | "account"): WorkSection => ({
    kind,
    ...cut(
      kind === "project"
        ? summed(all.map(({ piece, tokens }) => projectOf(piece, tokens)))
        : spentOn(all, filter, kind),
    ),
  });
  const talks = (some: readonly Within<Answered>[]) =>
    cut(talksOf(some, filter, isOpen));
  // Its answers are the list (`GET /api/work/answers`).
  if (group === "conversation") return [];
  if (group === "model") return [shares("account"), shares("project")];
  if (group === "account") return [shares("model"), shares("project")];
  if (group === "project") return [{ kind: "talks", ...talks(found) }];
  if (group === "by" && key === "schedule")
    return [{ kind: "schedules", ...talks(found) }];
  if (group === "by" && !HANDS_OUT.includes(key as WorkAsker))
    return [{ kind: "talks", ...talks(found) }];
  return summed(found.map(({ piece, tokens }) => projectOf(piece, tokens))).map(
    ({ key: id, name }) => ({
      kind: "talks",
      project: { key: id, ...given({ name }) },
      ...talks(
        found.filter(
          ({ piece }) => (piece.answer.project ?? NO_PROJECT) === id,
        ),
      ),
    }),
  );
}

const projectOf = ({ answer }: Piece, tokens: number): WorkChoice => ({
  ...given({ name: answer?.projectName }),
  key: answer === undefined ? EARLIER : (answer.project ?? NO_PROJECT),
  tokens,
});

/** What was spent by model or by account. */
const spentOn = (
  found: readonly Within<Piece>[],
  filter: WorkFilter,
  field: "model" | "account",
): WorkChoice[] =>
  summed(
    found.flatMap(({ piece }) =>
      partsOf(piece, narrowed(filter)).map((part) => ({
        key: part[field],
        tokens: part.tokens,
      })),
    ),
  );

/** One row for each conversation, or for each schedule where that is known. Newest answers come first. */
function talksOf(
  found: readonly Within<Answered>[],
  filter: WorkFilter,
  isOpen: (conversation: number) => boolean,
): WorkTalk[] {
  const rows = new Map<string, Within<Answered>[]>();
  const scheduled = filter.group === "by" && filter.key === "schedule";
  for (const one of found) {
    const { answer, schedule } = one.piece;
    const key =
      (scheduled ? schedule : undefined) ?? String(answer.conversation);
    const had = rows.get(key);
    if (had === undefined) rows.set(key, [one]);
    else had.push(one);
  }
  return [...rows.values()]
    .flatMap((some) => {
      const [newest] = some;
      if (newest === undefined) return [];
      const { at, outcome, text, schedule } = newest.piece;
      const { conversation, title, project, projectName } = newest.piece.answer;
      return [
        {
          ...{ conversationId: conversation, open: isOpen(conversation) },
          answers: some.length,
          failed: some.filter(({ piece }) => piece.answer.failed).length,
          tokens: some.reduce((sum, { tokens }) => sum + tokens, 0),
          models: spentOn(some, filter, "model").flatMap(
            ({ key }) => key || [],
          ),
          ...{ at, outcome },
          ...given({ title, project, projectName, schedule, text }),
        },
      ];
    })
    .sort((a, b) => b.tokens - a.tokens || b.at - a.at);
}
