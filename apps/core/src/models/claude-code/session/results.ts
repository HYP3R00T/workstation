// What Claude Code's own tools give their hooks as a result: the words in it, and the same with other words in their
// place. It takes a changed result only in the tool's own shape, and otherwise shows the model the old one without a word.
import { failedIn } from "./reach.ts";

type Fields = Record<string, unknown>;
type Shape = {
  said: (result: Fields) => string;
  /** Undefined where this result has no place for words. */
  put?: (result: Fields, text: string) => Fields | undefined;
};

const joined = (...parts: unknown[]) => parts.filter(Boolean).join("\n");
const written: Shape = {
  said: ({ filePath, notebook_path }) =>
    `Written: ${filePath ?? notebook_path ?? "the file"}`,
};

const SHAPES: Record<string, Shape> = {
  Bash: {
    said: ({ stdout, stderr }) => joined(stdout, stderr),
    put: (
      // A long output is also in a file, which the model would be sent to.
      { persistedOutputPath: _, persistedOutputSize: __, ...result },
      text,
    ) => {
      if (result.isImage === true) return undefined;
      const end = /\[It ended with exit code \d+\.\]\s*$/.exec(
        String(result.stdout ?? ""),
      )?.[0];
      return {
        ...result,
        stdout: failedIn(text) ? text : joined(text, end),
        stderr: "",
      };
    },
  },
  Read: {
    said: ({ type, file }) =>
      String((file as Fields | undefined)?.content ?? `[${type}]`),
    put: ({ type, file, ...result }, text) =>
      type === "text"
        ? {
            ...{ ...result, type },
            file: {
              ...(file as Fields),
              content: text,
              numLines: text.split("\n").length,
            },
          }
        : undefined,
  },
  Glob: {
    said: ({ filenames }) => joined(...((filenames as unknown[]) ?? [])),
    put: (result, text) => {
      const filenames = text.split("\n").filter(Boolean);
      return { ...result, filenames, numFiles: filenames.length };
    },
  },
  WebFetch: {
    said: ({ result }) => String(result ?? ""),
    put: (result, text) => ({ ...result, result: text }),
  },
  WebSearch: {
    said: ({ results }) =>
      joined(
        ...((results as unknown[]) ?? []).map((item) =>
          typeof item === "string" ? item : JSON.stringify(item),
        ),
      ),
    put: (result, text) => ({ ...result, results: [text] }),
  },
  Write: written,
  Edit: written,
  NotebookEdit: written,
};

const isText = (part: unknown): part is { type: "text"; text: string } =>
  (part as Fields | null)?.type === "text";

/** What a step came to, in words. A failed one is words already. */
export function saidBy(tool: string, result: unknown): string {
  if (typeof result === "string") return result;
  if (Array.isArray(result))
    return joined(...result.filter(isText).map(({ text }) => text));
  const shape = SHAPES[tool];
  return shape === undefined || result === null || typeof result !== "object"
    ? (JSON.stringify(result) ?? "")
    : shape.said(result as Fields);
}

/** The result with these words in place of its own; undefined where it has no place for them. */
export function withWords(
  tool: string,
  result: unknown,
  text: string,
): unknown {
  // Nothing at all would read as a tool that said nothing of its own.
  const words = text === "" ? "(nothing)" : text;
  if (tool.startsWith("mcp__"))
    return Array.isArray(result) ? [{ type: "text", text: words }] : words;
  return result === null || typeof result !== "object"
    ? undefined
    : SHAPES[tool]?.put?.(result as Fields, words);
}

/** Whether what the model got has these words, so that they need not be said again. A file's lines come with numbers. */
export const arrived = (got: string, text: string): boolean => {
  const plain = got.replace(/^\s*\d+(?:→|\t)/gm, "");
  return [got, plain].some((all) =>
    all.includes(text.trim() === "" ? "(nothing)" : text.trim()),
  );
};
