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
import type { ModelThinkingLevel } from "../../../models/engine/ai.ts";
import { placesIn } from "./step-values.ts";

const NAME = /^[a-z][a-z0-9_]{0,47}$/;
const EFFORTS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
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

type Problem = { problem: string };
type Fields = Record<string, string>;

/** The fields above a step's text, and the text. Undefined where no empty line is between them. */
function fieldsAndText(
  lines: readonly string[],
): { fields: Fields; body: string } | undefined {
  const fields: Fields = {};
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
    return undefined;
  return { fields, body: lines.slice(index).join("\n").trim() };
}

/** What is wrong with a step's text, for what the step does. */
function wrongText(
  kind: Step["kind"],
  does: string,
  body: string,
): string | undefined {
  if (body === "" && kind !== "tool") return "it has no text.";
  if (kind === "command" && placesIn(body).length > 0)
    return 'a command gets values as "$INPUT_NAME" and "$STEP_NAME", not as {{name}}.';
  if (kind !== "tool") return undefined;
  if (!/^[A-Za-z][\w-]*$/.test(does))
    return '"do" is agent, command or the name of a tool.';
  try {
    const args: unknown = JSON.parse(body || "{}");
    if (args === null || typeof args !== "object" || Array.isArray(args))
      return "its text is the tool's input, a JSON object.";
  } catch {
    return 'its text is the tool\'s input as JSON, with {{…}} only inside "quotes".';
  }
  return undefined;
}

/** What is wrong with a step's fields. */
function wrongField(kind: Step["kind"], fields: Fields): string | undefined {
  const known = [...FIELDS.any, ...FIELDS[kind]];
  const unknown = Object.keys(fields).find((key) => !known.includes(key));
  if (unknown !== undefined)
    return `"${unknown}" is not a field of ${kind === "agent" ? "an agent" : `a ${kind}`}'s step. Those are ${known.join(", ")}. Text starts after an empty line.`;
  return undefined;
}

/** What is wrong with the values of its fields. */
function wrongValue({ most, timeout, effort }: Fields): string | undefined {
  const times = Number(most ?? 3);
  if (!(Number.isInteger(times) && times >= 1 && times <= MOST.backs))
    return `"most" is 1 to ${MOST.backs}.`;
  if (timeout !== undefined && !(Number(timeout) > 0))
    return '"timeout" is a number of seconds.';
  if (effort !== undefined && !EFFORTS.includes(effort))
    return `"effort" is one of ${EFFORTS.join(", ")}.`;
  return undefined;
}

function stepOf(name: string, lines: readonly string[]): Step | Problem {
  if (!NAME.test(name))
    return {
      problem: `"## ${name}" is not a step's name: lowercase letters, digits and _. Use ### for headings inside a step.`,
    };
  const read = fieldsAndText(lines);
  if (read === undefined)
    return {
      problem: `Step ${name}: leave an empty line between its fields and its text.`,
    };
  const { fields, body } = read;
  const does = fields.do?.trim() || "agent";
  const kind = does === "agent" || does === "command" ? does : "tool";
  const wrong =
    wrongField(kind, fields) ??
    wrongText(kind, does, body) ??
    wrongValue(fields);
  if (wrong !== undefined) return { problem: `Step ${name}: ${wrong}` };
  return {
    name,
    kind,
    most: Number(fields.most ?? 3),
    repeat: truthy(fields.repeat),
    body,
    ...given({
      tool: kind === "tool" ? does : undefined,
      as: fields.as || undefined,
      model: fields.model || undefined,
      effort: fields.effort as ModelThinkingLevel | undefined,
      timeout:
        fields.timeout === undefined ? undefined : Number(fields.timeout),
      back: fields.back || undefined,
      ask: fields.ask || undefined,
    }),
  };
}

/** The steps in a tool's text, or what is wrong with them. `input` names what the tool is called with. */
export function parseSteps(
  text: string,
  input: readonly string[],
): Step[] | Problem {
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
