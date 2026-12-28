// The cheap checks behind the habits: whether words promise something for later, whether a message corrects the agent,
// and whether two corrections are about the same thing. They only pick what is worth a closer look.
import type { TraceStep } from "@workstation/protocol";

/** Without code, quotes and lists of links: what is said, not shown. */
const spoken = (text: string): string =>
  text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/`[^`\n]*`/g, "code")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/[’‘]/g, "'");

const sentences = (text: string): string[] =>
  spoken(text)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((line) => line.replace(/^[\s*#\-–•\d.)]+/, "").trim())
    .filter((line) => line !== "");

const WILL = /\b(i'll|i will|i'm going to|i am going to)\b/i;
const LATER =
  /\b(later|tomorrow|tonight|next (time|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(in|after) (a|an|\d+|a few|some) (minutes?|hours?|days?|weeks?)|(every|each) (minute|hour|day|morning|evening|night|week|month)|(once|when|as soon as|after) (it|they|the|that|this|ci)\b|(at|by) \d{1,2}([:.]\d\d)?( ?[ap]m)?\b)/i;
const ACT =
  /\b(check|remind|look|watch|monitor|follow|come back|get back|report|update|send|run|try|tell|keep|post|let you know|return)\b/i;
const PLAIN =
  /\b(keep an eye|check back|follow up|get back to you|remind you|report back)\b/i;
/** Waiting for the person, or only an offer: nothing is promised. */
const DEPENDS =
  /\b(if|unless|would you|do you want|let me know|(once|when|after|until) you)\b/i;

/** The first sentence that promises to do something later, or undefined. */
export function promiseIn(text: string): string | undefined {
  return sentences(text).find(
    (line) =>
      !line.endsWith("?") &&
      WILL.test(line) &&
      !DEPENDS.test(line) &&
      (PLAIN.test(line) || (LATER.test(line) && ACT.test(line))),
  );
}

const CORRECTS =
  /^(no\b|nope\b|wrong\b|not (that|like|what|the)\b|that's (not|wrong)|this is (not|wrong)|(please )?(don't|do not|stop|never|always)\b|i (already |just )?(told|said|asked|meant)\b|i (don't|do not|didn't|did not) (want|ask)|you (keep|forgot|still|again)\b|again\b|as i said|like i said|use \S+.*\b(not|instead)\b)/i;

/** Whether a message tells the agent that it did something the wrong way. */
export const isCorrection = (text: string): boolean =>
  sentences(text.slice(0, 1500))
    .slice(0, 6)
    .some((line) => CORRECTS.test(line));

const COMMON = new Set(
  "a about again all already also always an and any are as asked at be but by can could did do does don done dont for from had has have how i if in instead into is it its just keep like me meant more my need never no nope not now of on one only or please said same should so still stop that the them then there these they this those time to told too use used using want was we were what when which why will with wrong would you your".split(
    " ",
  ),
);

/** The words that carry what a text is about, with common endings dropped. */
export function subjectOf(text: string): Set<string> {
  return new Set(
    spoken(text)
      .replace(/'(s|t|re|ve|ll|d|m)\b/gi, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}_-]+/u)
      .filter((word) => word.length > 1 && !COMMON.has(word))
      .map((word) => word.replace(/(ing|ed|es|s)$/, "") || word),
  );
}

/** How much two texts are about the same thing, 0 to 1, by the shorter one's words. */
export function likeness(a: string, b: string): number {
  const [one, other] = [subjectOf(a), subjectOf(b)];
  const smaller = Math.min(one.size, other.size);
  if (smaller === 0) return 0;
  return [...one].filter((word) => other.has(word)).length / smaller;
}

/** The earlier tries of a call that failed the same way, newest last: the same arguments, or the same error. */
export function sameFailures(
  steps: readonly TraceStep[],
  call: { name: string; text: string; error: string },
): TraceStep[] {
  const found: TraceStep[] = [];
  for (const step of steps.toReversed()) {
    if (step.kind !== "tool" || step.name !== call.name) continue;
    // A cut text says nothing about the rest of it.
    const same = step.text === call.text && !call.text.endsWith("…");
    if (step.error === undefined && same) break;
    if (step.error !== undefined && (same || step.error === call.error))
      found.unshift(step);
  }
  return found;
}
