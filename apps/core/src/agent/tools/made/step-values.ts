// The values in a step's text: {{topic}} from the tool's input, {{draft}} or {{draft.title}} from what an earlier step
// gave, and {{feedback}}. A command has them in variables of the shell instead.
import { quote } from "../../../base/shared/shell.ts";
import type { JsonValue } from "../../../models/engine/chord-json.ts";

const PLACE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** What a step gave: its words, and its value where it has more than words. */
export type Gave = { text: string; value: JsonValue };

/** The names between {{ and }} in a text. */
export const placesIn = (text: string) =>
  [...text.matchAll(PLACE)].map((match) => match[1] ?? "");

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
