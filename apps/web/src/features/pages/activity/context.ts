// The one line an opened group of the Activity page begins with: what its numbers alone do not say of it.
import type {
  WorkAsker,
  WorkGrouping,
  WorkInside,
} from "@workstation/protocol";
import { elapsed } from "@/state/conversations/run-state.ts";
import { timeText, tokensText, whenText } from "./words.ts";

const many = (count: number, what: string): string =>
  `${count.toLocaleString()} ${what}${count === 1 ? "" : "s"}`;

const ASKERS: Record<WorkAsker, (inside: WorkInside) => string> = {
  you: ({ conversations }) =>
    `What you asked for yourself, in ${many(conversations, "conversation")}.`,
  athena: () => "What Athena handed out, by project.",
  lead: () => "What the Leads handed out, by project.",
  agent: () => "What agents handed to each other, by project.",
  schedule: ({ answers, days }) =>
    `Ran ${many(answers, "time")} on ${many(days, "day")}.`,
  studio: ({ conversations }) =>
    `What studios started, in ${many(conversations, "conversation")}.`,
  workstation: ({ conversations }) =>
    `What Workstation started by itself, in ${many(conversations, "conversation")}.`,
};

export function contextOf(
  kind: WorkGrouping,
  key: string,
  inside: WorkInside,
  now: number,
  /** A model with its provider. */
  modelName: (key: string) => string,
): string {
  const { answers, failed, tokens, ms, timed, conversations, days } = inside;
  const each = tokensText(Math.round(tokens / Math.max(1, answers)));
  const long = timed === 0 ? "" : elapsed(ms / timed);
  if (kind === "project")
    return [
      `${many(conversations, "conversation")} on ${many(days, "day")}.`,
      inside.model === undefined
        ? undefined
        : `Mostly ${modelName(inside.model)}.`,
      `Last answer: ${whenText(inside.last, now)}.`,
    ]
      .filter(Boolean)
      .join(" ");
  if (kind === "conversation")
    return `${timed === 0 ? "" : `${elapsed(ms)} of work, `}${each} tokens an answer on average.`;
  if (key === "" && (kind === "model" || kind === "account"))
    return "Small amounts that were written down without a model, such as for a tool's own question.";
  if (kind === "model")
    return `${each} tokens${long === "" ? "" : ` and ${long}`} an answer on average. ${failed === 0 ? "None" : failed.toLocaleString()} failed.`;
  if (kind === "account")
    return key.endsWith("?")
      ? "From before accounts were written down with each answer, or where nobody could tell."
      : `${many(answers, "answer")} in ${many(conversations, "conversation")}.`;
  if (kind === "day")
    return `From ${timeText(inside.first)} to ${timeText(inside.last)}, on ${many(inside.projects, "project")}.`;
  return key in ASKERS
    ? ASKERS[key as WorkAsker](inside)
    : "Nobody wrote down who asked for it.";
}
