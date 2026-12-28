// What a step of a tool calls, and how what the call gave is read.
import { given } from "../../../base/shared/given.ts";
import type { JsonValue } from "../../../models/engine/chord-json.ts";
import type {
  JsonObject,
  NestedToolExecutionResult,
} from "../../../models/engine/durable.ts";
import {
  commandWith,
  fillJson,
  fillText,
  type Gave,
  type Known,
} from "./step-values.ts";
import type { Step } from "./steps.ts";

export const words = (value: JsonValue | undefined): string =>
  typeof value === "string" ? value : JSON.stringify(value);

/** What a step calls: a tool of the conversation, and its input. */
export function callOf(
  step: Step,
  known: Known,
  before: Gave | undefined,
): { name: string; args: JsonObject } {
  if (step.kind === "command")
    return {
      name: "bash",
      args: {
        command: commandWith(step.body, known),
        ...given({ timeout: step.timeout }),
      },
    };
  if (step.kind === "tool")
    return {
      name: step.tool ?? "",
      args: fillJson(JSON.parse(step.body || "{}"), known) as JsonObject,
    };
  const task = [
    fillText(step.body, known),
    ...(known.feedback === "" || /\{\{\s*feedback\s*\}\}/.test(step.body)
      ? []
      : [
          ...(before === undefined
            ? []
            : [`Your earlier answer:\n${before.text}`]),
          `What must change:\n${known.feedback}`,
        ]),
    step.back === undefined
      ? "Your answer is handed on as it is: write only what was asked for, with no report around it."
      : `You check this work. End with the line "Verdict: pass", or with "Verdict: back" when it must change: then say what, as all you wrote goes back to whoever did it.`,
  ].join("\n\n");
  return {
    name: "agent",
    args: {
      task,
      ...given({ agent: step.as, model: step.model, effort: step.effort }),
    },
  };
}

/** What a call gave, in words and as a value. */
export function gaveBy({
  structuredOutput: value,
  diagnostics,
}: NestedToolExecutionResult): Gave {
  if (value === undefined)
    return {
      text: diagnostics.map(({ message }) => message).join("\n"),
      value: "",
    };
  // A command's value is what it printed.
  const printed =
    typeof value === "object" &&
    value !== null &&
    "exitCode" in value &&
    "output" in value
      ? value.output
      : undefined;
  const text = (
    Array.isArray(value)
      ? value.map((block) =>
          typeof block === "object" && block !== null && "text" in block
            ? String(block.text)
            : "",
        )
      : [words(printed ?? value)]
  )
    .join("")
    .trim();
  return { text, value: printed === undefined ? value : text };
}

/** What an agent that checks said of the work. */
export const verdictOf = (text: string): string | undefined =>
  [...text.matchAll(/\bverdict\W+(pass|back)\b/gi)].at(-1)?.[1]?.toLowerCase();
