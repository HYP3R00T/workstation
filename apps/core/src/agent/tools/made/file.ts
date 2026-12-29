// A tool's file: Markdown with a few fields on top, as hooks and skills are written, and a script under them.
//
//   ---
//   description: Says the weather now in a city.
//   input:
//     city: text, the city's name
//     unit?: celsius | fahrenheit
//   run: bash
//   timeout: 30
//   ---
//   curl -s "https://wttr.in/$INPUT_CITY?format=3"
//
// `run` is bash, node (an ES module) or python. The script has what it was called with as `input` in node and python,
// and in bash as INPUT_CITY and so on. What it prints is the result. With `run: steps` there are steps for agents,
// commands and other tools in place of a script (steps.ts).
import type { AbilityCard } from "@workstation/protocol";
import { parseFrontmatter } from "../../../base/shared/frontmatter.ts";
import { given } from "../../../base/shared/given.ts";
import { parseSteps, type Step } from "./steps.ts";

export const TOOL_NAME = /^[a-z][a-z0-9_]{1,47}$/;
const LANGUAGES = ["bash", "node", "python"] as const;
const RUNS = [...LANGUAGES, "steps"] as const;
const TIMEOUT = { standard: 60, most: 600 };
const MOST_TEXT = 100_000;

export type MadeToolFile = {
  name: string;
  label: string;
  description: string;
  card?: AbilityCard;
  parameters: {
    type: "object";
    properties: Record<string, Record<string, unknown>>;
    required: string[];
    additionalProperties: false;
  };
  /** What its script is written in; one with steps has none. */
  run: (typeof LANGUAGES)[number];
  steps?: Step[];
  timeoutMs: number;
  body: string;
};

const TYPES: Record<string, Record<string, unknown>> = {
  text: { type: "string" },
  number: { type: "number" },
  whole: { type: "integer" },
  "yes/no": { type: "boolean" },
  list: { type: "array", items: { type: "string" } },
};

/** "text, the city's name" or "celsius | fahrenheit, the unit" as a JSON schema; undefined when it says no type. */
function fieldOf(value: string): Record<string, unknown> | undefined {
  const [first = "", ...rest] = value.split(",");
  const kind = first.trim();
  const about = rest.join(",").trim();
  const schema = kind.includes("|")
    ? { type: "string", enum: kind.split("|").map((choice) => choice.trim()) }
    : Object.hasOwn(TYPES, kind)
      ? TYPES[kind]
      : undefined;
  return schema && { ...schema, ...(about ? { description: about } : {}) };
}

/** The tool in a file, or why it is not one. */
export function parseTool(
  name: string,
  text: string,
): MadeToolFile | { problem: string } {
  if (!TOOL_NAME.test(name))
    return {
      problem:
        "Its file name is lowercase letters, digits and _, starting with a letter, then .md.",
    };
  if (text.length > MOST_TEXT)
    return { problem: `It is over ${MOST_TEXT / 1000} KB.` };
  const parsed = parseFrontmatter(text);
  if (parsed === undefined)
    return { problem: "It does not start with a --- block of fields." };
  const { fields, maps } = parsed;
  const description = fields.description?.trim() ?? "";
  if (description === "")
    return { problem: '"description" says what it does, for the agents.' };
  const body = parsed.body.trim();
  if (body === "") return { problem: "There is no script under its fields." };
  const run = (fields.run?.trim() ?? "bash") as (typeof RUNS)[number];
  if (!RUNS.includes(run))
    return { problem: `"run" is one of ${RUNS.join(", ")}.` };
  if (run === "steps" && fields.timeout !== undefined)
    return { problem: '"timeout" belongs to a step with a command.' };
  const seconds = Number(fields.timeout ?? TIMEOUT.standard);
  if (!(seconds > 0 && seconds <= TIMEOUT.most))
    return { problem: `"timeout" is 1 to ${TIMEOUT.most} seconds.` };
  if (fields.input !== undefined && fields.input !== "")
    return { problem: '"input" holds one indented line for each field.' };
  const properties: MadeToolFile["parameters"]["properties"] = {};
  const required: string[] = [];
  for (const [key, value] of Object.entries(maps.input ?? {})) {
    const field = key.replace(/\?$/, "");
    const schema = fieldOf(value);
    if (!/^[a-z][a-z0-9_]*$/.test(field))
      return {
        problem: `The input "${field}" is lowercase letters, digits and _.`,
      };
    if (schema === undefined)
      return {
        problem: `The input "${field}" starts with its kind: ${Object.keys(TYPES).join(", ")}, or choices as "a | b". Then a comma and what it is.`,
      };
    properties[field] = schema;
    if (!key.endsWith("?")) required.push(field);
  }
  const steps =
    run === "steps" ? parseSteps(body, Object.keys(properties)) : undefined;
  if (steps !== undefined && "problem" in steps) return steps;
  const card = given({
    use: fields.use,
    avoid: fields.avoid,
    with: fields.with?.split(/[\s,]+/).filter(Boolean),
  });
  return {
    name,
    label: fields.label?.trim() || labelOf(name),
    description,
    ...(Object.keys(card).length === 0 ? {} : { card }),
    parameters: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
    run: run === "steps" ? "bash" : run,
    ...given({ steps }),
    timeoutMs: seconds * 1000,
    body,
  };
}

const labelOf = (name: string) => {
  const words = name.replaceAll("_", " ");
  return `${words[0]?.toUpperCase()}${words.slice(1)}`;
};
