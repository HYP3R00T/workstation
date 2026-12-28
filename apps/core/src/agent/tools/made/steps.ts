// The steps of a tool whose `run` is `steps`: work of several parts in a file, each done by an agent, a command or
// another tool, one after the other.
//
//   ## draft
//   as: writer
//
//   Write a post about {{topic}}.
//
//   ## check
//   do: command
//   back: draft
//
//   test "$(printf %s "$STEP_DRAFT" | wc -w)" -lt 300
//
//   ## publish
//   do: publish_post
//   ask: Publish this post?
//
//   {"text": "{{draft}}"}
//
// A step's text may use the tool's input and what earlier steps gave: {{topic}}, {{draft}}, or {{draft.title}} from
// JSON. A command has them as INPUT_TOPIC and STEP_DRAFT, never written into it, so they cannot become code.

import { truthy } from "../../../base/shared/frontmatter.ts";
import { given } from "../../../base/shared/given.ts";
import { quote } from "../../../base/shared/shell.ts";
import type { ModelThinkingLevel } from "../../../models/engine/ai.ts";
import type { JsonValue } from "../../../models/engine/chord-json.ts";

const NAME = /^[a-z][a-z0-9_]{0,47}$/;
const EFFORTS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const PLACE = /\{\{\s*([^{}]+?)\s*\}\}/g;
const MOST = { steps: 30, backs: 20 };
const FIELDS = {
  any: ["do", "back", "most", "ask", "repeat"],
  agent: ["as", "model", "effort"],
  command: ["timeout"],
  tool: [],
} satisfies Record<string, string[]>;
const ALL_FIELDS: string[] = Object.values(FIELDS).flat();

export type Step = {
  name: string;
  /** `agent`, `command`, or the name of a tool. */
  kind: "agent" | "command" | "tool";
  tool?: string;
  as?: string;
  model?: string;
  effort?: ModelThinkingLevel;
  timeout?: number;
  /** It checks: the step its failure sends the work back to, and how often it may. */
  back?: string;
  most: number;
  /** What the owner is asked before it. */
  ask?: string;
  /** Running it twice does no harm, so one that a restart cut off runs again without asking. */
  repeat: boolean;
  body: string;
};

/** What a step gave: its words, and its value where it has more than words. */
export type Gave = { text: string; value: JsonValue };

const placesIn = (text: string) =>
  [...text.matchAll(PLACE)].map((match) => match[1] ?? "");

function stepOf(
  name: string,
  lines: readonly string[],
): Step | { problem: string } {
  const wrong = (problem: string) => ({ problem: `Step ${name}: ${problem}` });
  if (!NAME.test(name))
    return {
      problem: `"## ${name}" is not a step's name: lowercase letters, digits and _. Use ### for headings inside a step.`,
    };
  const fields: Record<string, string> = {};
  // Many leave an empty line under a heading. Fields may follow it too, but then a text's own "note: …" is no field.
  const first = Math.max(
    lines.findIndex((line) => line.trim() !== ""),
    0,
  );
  const key = /^([a-z]+):/.exec(lines[first] ?? "")?.[1] ?? "";
  const start = ALL_FIELDS.includes(key) ? first : 0;
  let index = start;
  for (; index < lines.length; index++) {
    const [, key, value] =
      /^([a-z]+):\s*(.*)$/.exec(lines[index]?.trimEnd() ?? "") ?? [];
    if (key === undefined) break;
    fields[key] = value ?? "";
  }
  if (
    index > start &&
    lines[index] !== undefined &&
    lines[index]?.trim() !== ""
  )
    return wrong("leave an empty line between its fields and its text.");
  const does = fields.do?.trim() || "agent";
  const kind = does === "agent" || does === "command" ? does : "tool";
  const known = [...FIELDS.any, ...FIELDS[kind]];
  const unknown = Object.keys(fields).find((key) => !known.includes(key));
  if (unknown !== undefined)
    return wrong(
      `"${unknown}" is not a field of ${kind === "agent" ? "an agent" : `a ${kind}`}'s step. Those are ${known.join(", ")}. Text starts after an empty line.`,
    );
  const body = lines.slice(index).join("\n").trim();
  if (body === "" && kind !== "tool") return wrong("it has no text.");
  if (kind === "tool") {
    if (!/^[A-Za-z][\w-]*$/.test(does))
      return wrong('"do" is agent, command or the name of a tool.');
    try {
      const args: unknown = JSON.parse(body || "{}");
      if (args === null || typeof args !== "object" || Array.isArray(args))
        return wrong("its text is the tool's input, a JSON object.");
    } catch {
      return wrong(
        'its text is the tool\'s input as JSON, with {{…}} only inside "quotes".',
      );
    }
  }
  if (kind === "command" && placesIn(body).length > 0)
    return wrong(
      'a command gets values as "$INPUT_NAME" and "$STEP_NAME", not as {{name}}.',
    );
  const most = Number(fields.most ?? 3);
  if (!(Number.isInteger(most) && most >= 1 && most <= MOST.backs))
    return wrong(`"most" is 1 to ${MOST.backs}.`);
  const timeout =
    fields.timeout === undefined ? undefined : Number(fields.timeout);
  if (timeout !== undefined && !(timeout > 0))
    return wrong('"timeout" is a number of seconds.');
  if (fields.effort !== undefined && !EFFORTS.includes(fields.effort))
    return wrong(`"effort" is one of ${EFFORTS.join(", ")}.`);
  return {
    name,
    kind,
    most,
    repeat: truthy(fields.repeat),
    body,
    ...given({
      tool: kind === "tool" ? does : undefined,
      as: fields.as || undefined,
      model: fields.model || undefined,
      effort: fields.effort as ModelThinkingLevel | undefined,
      timeout,
      back: fields.back || undefined,
      ask: fields.ask || undefined,
    }),
  };
}

/** The steps in a tool's text, or what is wrong with them. `input` names what the tool is called with. */
export function parseSteps(
  text: string,
  input: readonly string[],
): Step[] | { problem: string } {
  const parts = text.split(/^## +/m);
  if (parts[0]?.trim() !== "" || parts.length < 2)
    return { problem: 'Steps start with "## name", with nothing before them.' };
  if (parts.length - 1 > MOST.steps)
    return { problem: `It has more than ${MOST.steps} steps.` };
  const steps: Step[] = [];
  for (const part of parts.slice(1)) {
    const [heading = "", ...lines] = part.split(/\r?\n/);
    const step = stepOf(heading.trim(), lines);
    if ("problem" in step) return step;
    const { name } = step;
    const before = steps.map((item) => item.name);
    if (before.includes(name) || input.includes(name) || name === "feedback")
      return { problem: `Step ${name}: another name, this one is taken.` };
    if (step.back !== undefined && !before.includes(step.back))
      return { problem: `Step ${name}: "back" names an earlier step.` };
    const strange = placesIn(step.body).find((place) => {
      const [first = ""] = place.split(".");
      return ![...before, ...input, "feedback"].includes(first);
    });
    if (strange !== undefined)
      return {
        problem: `Step ${name}: {{${strange}}} is neither an input nor an earlier step.`,
      };
    steps.push(step);
  }
  return steps;
}

export type Known = {
  input: Readonly<Record<string, unknown>>;
  gave: Readonly<Record<string, Gave>>;
  feedback: string;
};

/** What a place in a text stands for. Throws, in words for the agent, where a step's JSON has no such part. */
function placeValue(
  place: string,
  { input, gave, feedback }: Known,
): JsonValue {
  if (place === "feedback") return feedback;
  const [first = "", ...path] = place.split(".");
  const step = Object.hasOwn(gave, first) ? gave[first] : undefined;
  let value: unknown = step === undefined ? input[first] : step.value;
  if (path.length === 0) return (value ?? "") as JsonValue;
  if (typeof value === "string")
    try {
      // Agents like to put JSON in a code block.
      value = JSON.parse(value.replace(/^\s*```\w*\n|\n```\s*$/g, ""));
    } catch {
      throw new Error(`{{${place}}}: what ${first} gave is not JSON.`);
    }
  for (const key of path) {
    if (
      value === null ||
      typeof value !== "object" ||
      !Object.hasOwn(value, key)
    )
      throw new Error(`{{${place}}}: what ${first} gave has no "${key}".`);
    value = (value as Record<string, unknown>)[key];
  }
  return value as JsonValue;
}

const plain = (value: JsonValue) =>
  typeof value === "string" ? value : JSON.stringify(value);

export const fillText = (text: string, known: Known): string =>
  text.replaceAll(PLACE, (_, place: string) => plain(placeValue(place, known)));

/** Fills the strings in a tool's input. One that is a place and nothing else becomes the value itself. */
export function fillJson(value: JsonValue, known: Known): JsonValue {
  if (typeof value === "string") {
    const only = /^\{\{\s*([^{}]+?)\s*\}\}$/.exec(value)?.[1];
    return only === undefined
      ? fillText(value, known)
      : placeValue(only, known);
  }
  if (Array.isArray(value)) return value.map((item) => fillJson(item, known));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, fillJson(item, known)]),
  );
}

/** Longer than this and the shell takes no command at all. */
const MOST_COMMAND = 100_000;

/** A command with what it names of the input and the earlier steps set before it, quoted. */
export function commandWith(body: string, known: Known): string {
  const values = {
    ...Object.fromEntries(
      Object.entries(known.input).map(([key, value]) => [
        `INPUT_${key.toUpperCase()}`,
        plain((value ?? "") as JsonValue),
      ]),
    ),
    ...Object.fromEntries(
      Object.entries(known.gave).map(([key, { text }]) => [
        `STEP_${key.toUpperCase()}`,
        text,
      ]),
    ),
    FEEDBACK: known.feedback,
  };
  const used = Object.entries(values).filter(([key]) =>
    new RegExp(`\\b${key}\\b`).test(body),
  );
  if (used.length === 0) return body;
  const command = `export ${used.map(([key, value]) => `${key}=${quote(value.replaceAll("\0", ""))}`).join(" ")}\n${body}`;
  if (command.length > MOST_COMMAND)
    throw new Error(
      `${used.map(([key]) => key).join(", ")}: too long for a command. Have the step write a file, and say its path.`,
    );
  return command;
}
