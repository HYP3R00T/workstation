// A widget's file as text: an Astro component whose first lines also say what it is. Those are read here without
// running anything, so each is a plain value on one line.
import { WIDGET_SIZE, WidgetSize } from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";

const EVERY_MINUTES = 5;
const FRONT = /^\s*---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const FIELD =
  /^export\s+const\s+(title|icon|size|conversation|refresh|every)\b\s*(?::[^=]+)?=\s*(.*?)\s*;?\s*$/gm;

export type WidgetFile = {
  title: string;
  icon?: string | undefined;
  size: WidgetSize;
  /** The conversation its answers go to. */
  conversation?: number | undefined;
  /** A command that makes its data, and the minutes between two runs. */
  refresh?: string | undefined;
  every: number;
  source: string;
};

/** A value as code writes it: a text in any quotes, a number, or a list of them. */
function plainValue(code: string): unknown {
  const quoted =
    /^'((?:[^'\\]|\\')*)'$/.exec(code) ??
    /^`((?:[^`\\$]|\$(?!\{))*)`$/.exec(code);
  if (quoted !== null) return (quoted[1] ?? "").replaceAll("\\'", "'");
  try {
    return JSON.parse(code.replace(/\s+as\s+const$/, ""));
  } catch {
    return undefined;
  }
}

/** A widget's file, or why it is not one. */
export function parseWidget(source: string): WidgetFile | { problem: string } {
  const front = FRONT.exec(source);
  if (front === null)
    return { problem: "It does not start with a block between two --- lines." };
  if (source.slice(front[0].length).trim() === "")
    return { problem: "There is nothing under its second --- line." };
  const fields: Record<string, unknown> = {};
  for (const [, name = "", code = ""] of (front[1] ?? "").matchAll(FIELD)) {
    fields[name] = plainValue(code);
    if (fields[name] === undefined)
      return {
        problem: `"${name}" is a plain value on one line, such as export const title = "Usage";`,
      };
  }
  const { title, icon, conversation, refresh } = fields;
  if (typeof title !== "string" || title.trim() === "")
    return { problem: 'It has no title: export const title = "Usage";' };
  const size = WidgetSize.safeParse(fields.size ?? WIDGET_SIZE);
  if (!size.success)
    return {
      problem:
        '"size" is its width, 3 to 12, and its height, 1 to 12: export const size = [4, 3];',
    };
  const every = Number(fields.every ?? EVERY_MINUTES);
  if (!(every >= 1)) return { problem: '"every" is in minutes, 1 or more.' };
  return {
    title: title.trim().slice(0, 80),
    size: size.data,
    every,
    source,
    ...given({
      icon: typeof icon === "string" ? icon : undefined,
      refresh:
        typeof refresh === "string" && refresh !== "" ? refresh : undefined,
      conversation: Number(conversation) > 0 ? Number(conversation) : undefined,
    }),
  };
}

/** The same file, with the conversation its answers go to when it names none. */
export function answeringTo(
  source: string,
  conversation: number | undefined,
): string {
  const file = parseWidget(source);
  if (
    "problem" in file ||
    file.conversation !== undefined ||
    conversation === undefined
  )
    return source;
  return source.replace(
    /^\s*---[ \t]*\r?\n/,
    (line) => `${line}export const conversation = ${conversation};\n`,
  );
}
