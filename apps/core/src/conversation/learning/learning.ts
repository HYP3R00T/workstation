// What past work shows, counted here and not by a model: what the owner corrected more than once and which calls keep
// failing. A review gives these to a model with what was said, and the same counting tells later whether a change helped.
// Only whether two requests ask for the same is a decision model's to say, where one is connected.
import type { Evidence } from "@workstation/protocol";
import { oneLine } from "../../models/engine/trace.ts";
import type { Answer, Question } from "../../models/providers/decisions.ts";
import { isCorrection, subjectOf } from "./habit-checks.ts";

/** Something the owner said, or a call that failed. */
export type Moment = {
  text: string;
  at: number;
  conversation: number;
  /** For a call that failed. */
  tool?: string | undefined;
};

export type Signal = Evidence & { conversations: number };

/** How often each has to come up to say something. */
const LEAST = { correction: 2, failure: 3 };

/** Words two corrections must share, at least, and the part of the shorter one that is. */
const SHARED = 2;
const PART = 0.5;

function alike(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared >= SHARED && shared / Math.min(a.size, b.size) >= PART;
}

/** A call by what it does: its first line, with every number the same. */
const callOf = ({
  text,
  tool,
}: {
  text: string;
  tool?: string | undefined;
}): string => `${tool} ${oneLine(text).slice(0, 120).replace(/\d+/g, "0")}`;

type Group = { first: Moment; words: Set<string>; all: Moment[] };

const signalOf = (kind: Evidence["kind"], { first, all }: Group): Signal => ({
  kind,
  text: oneLine(first.text),
  times: all.length,
  ...(first.tool === undefined ? {} : { tool: first.tool }),
  conversations: new Set(all.map((moment) => moment.conversation)).size,
});

/** How many conversations the same request comes up in before it is worth an offer, and how alike the words are. */
const ASKED = { conversations: 3, shared: 3, part: 0.6 };

function sameRequest(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const shared = [...a].filter((word) => b.has(word)).length;
  return (
    shared >= ASKED.shared && shared / Math.max(a.size, b.size) >= ASKED.part
  );
}

/** Alike enough to ask a model about. */
const maybeSame = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => {
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared >= 2 || (shared === 1 && Math.min(a.size, b.size) <= 3);
};

/** Requests in groups, each message with the first one it is the `same` as and shares most words with. */
function grouped(said: readonly Moment[], same: typeof sameRequest): Group[] {
  const groups: Group[] = [];
  for (const moment of said) {
    // One that names a skill has something made for it already; an offer that was taken up is no request
    // (those from before name the skill make-things).
    if (
      isCorrection(moment.text) ||
      /(^|\s)\$[a-z]|\bskill (workstation|make-things)\b/.test(moment.text)
    )
      continue;
    const words = subjectOf(moment.text);
    if (words.size < ASKED.shared) continue;
    const shares = (item: Group) => item.words.intersection(words).size;
    const group = groups
      .filter((item) => same(item.words, words))
      .toSorted((a, b) => shares(b) - shares(a))[0];
    if (group === undefined)
      groups.push({ first: moment, words, all: [moment] });
    else group.all.push(moment);
  }
  return groups;
}

type Request = { signal: Signal; last: Moment };

/** The groups that came up in enough conversations, the most frequent first, each with its newest message. */
const often = (groups: readonly Group[]): Request[] =>
  groups
    .map((group) => ({
      signal: signalOf("request", group),
      last: group.all.reduce((a, b) => (b.at > a.at ? b : a)),
    }))
    .filter(({ signal }) => signal.conversations >= ASKED.conversations)
    .sort((a, b) => b.signal.times - a.signal.times);

/** What was asked for in several conversations, by the words the messages share. */
export const requestsIn = (said: readonly Moment[]): Request[] =>
  often(grouped(said, sameRequest));

/** Whether two requests may be the same: what a model would have to say no to. */
export const mayRepeat = (a: string, b: string): boolean =>
  maybeSame(subjectOf(a), subjectOf(b));

/** How many messages one question covers at most, and how much of each is read. */
const PAIRS = 40;
const READ = 400;

/**
 * What to ask a decision model to find repeated requests by what they mean, or undefined when no request came up in
 * enough conversations even by a loose match. `answered` makes the requests of its answers.
 */
export function requestsToJudge(said: readonly Moment[]):
  | {
      about: string;
      questions: Record<string, Question>;
      answered: (answers: Readonly<Record<string, Answer>>) => Request[];
    }
  | undefined {
  const groups = grouped(said, maybeSame).filter(
    (group) => often([group]).length > 0,
  );
  const pairs = groups
    .flatMap((group) => group.all.slice(1).map((moment) => ({ group, moment })))
    .slice(0, PAIRS);
  if (pairs.length === 0) return undefined;
  const same = (first: string, other: string): Question => ({
    type: "bool",
    instructions: `Would one saved recipe do both ${first} and ${other}?`,
    criteria: {
      true: "They ask for the same kind of work, if in other words or with other details.",
      false:
        "They ask for different work, even when it is about the same thing.",
    },
  });
  const nameOf = (group: Group) => `A${groups.indexOf(group) + 1}`;
  return {
    about: [
      "Messages in which a person asked an assistant for something:",
      ...groups.map(
        (group) =>
          `${nameOf(group)}: ${oneLine(group.first.text).slice(0, READ)}`,
      ),
      ...pairs.map(
        ({ moment }, at) =>
          `B${at + 1}: ${oneLine(moment.text).slice(0, READ)}`,
      ),
    ].join("\n"),
    questions: Object.fromEntries(
      pairs.map(({ group }, at) => [
        `B${at + 1}`,
        same(nameOf(group), `B${at + 1}`),
      ]),
    ),
    answered: (answers) =>
      often(
        groups.map((group) => ({
          ...group,
          all: [
            group.first,
            ...pairs.flatMap((pair, at) => {
              const answer = answers[`B${at + 1}`];
              return pair.group === group &&
                answer?.type === "bool" &&
                answer.answer
                ? [pair.moment]
                : [];
            }),
          ],
        })),
      ),
  };
}

/** What came up again and again, the most frequent first. */
export function signalsIn(
  said: readonly Moment[],
  failed: readonly Moment[],
): Signal[] {
  const corrections: Group[] = [];
  for (const moment of said) {
    if (!isCorrection(moment.text)) continue;
    const words = subjectOf(moment.text);
    const group = corrections.find((item) => alike(item.words, words));
    if (group === undefined)
      corrections.push({ first: moment, words, all: [moment] });
    else group.all.push(moment);
  }
  const failures = Map.groupBy(failed, callOf);
  return [
    ...corrections
      .filter(({ all }) => all.length >= LEAST.correction)
      .map((group) => signalOf("correction", group)),
    ...[...failures.values()]
      .filter((all) => all.length >= LEAST.failure)
      .map((all) =>
        signalOf("failure", { first: all[0] as Moment, words: new Set(), all }),
      ),
  ].sort((a, b) => b.times - a.times);
}

/** How often what a change was made for came up in `moments`. */
export function countOf(because: Evidence, moments: readonly Moment[]): number {
  if (because.kind === "failure")
    return moments.filter((moment) => callOf(moment) === callOf(because))
      .length;
  const words = subjectOf(because.text);
  if (because.kind === "request")
    return moments.filter(({ text }) => sameRequest(subjectOf(text), words))
      .length;
  return moments.filter(
    ({ text }) => isCorrection(text) && alike(subjectOf(text), words),
  ).length;
}
