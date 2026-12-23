// What past work shows, counted here and not by a model: what the owner corrected more than once and which calls keep
// failing. A review gives these to a model with what was said, and the same counting tells later whether a change helped.
import type { Evidence } from "@workstation/protocol";
import { oneLine } from "../engine/trace.ts";
import { isCorrection, subjectOf } from "./habits.ts";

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

/** What was asked for in several conversations, the most frequent first, each with its newest message. */
export function requestsIn(
  said: readonly Moment[],
): { signal: Signal; last: Moment }[] {
  const groups: Group[] = [];
  for (const moment of said) {
    // One that names a skill has something made for it already; an offer that was taken up is no request.
    if (
      isCorrection(moment.text) ||
      /(^|\s)\$[a-z]|\bskill make-things\b/.test(moment.text)
    )
      continue;
    const words = subjectOf(moment.text);
    if (words.size < ASKED.shared) continue;
    const group = groups.find((item) => sameRequest(item.words, words));
    if (group === undefined)
      groups.push({ first: moment, words, all: [moment] });
    else group.all.push(moment);
  }
  return groups
    .map((group) => ({
      signal: signalOf("request", group),
      last: group.all.reduce((a, b) => (b.at > a.at ? b : a)),
    }))
    .filter(({ signal }) => signal.conversations >= ASKED.conversations)
    .sort((a, b) => b.signal.times - a.signal.times);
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
