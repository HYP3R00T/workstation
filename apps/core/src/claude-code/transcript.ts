// Reads what Claude Code itself saved of a session: the results of its steps and the answer it ended with. After Core
// stopped without warning, that is where the truth about the step under way is.
import { readFile } from "node:fs/promises";

type Block = {
  type: string;
  text?: string;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
};
type Line = {
  type?: string;
  isSidechain?: boolean;
  isCompactSummary?: boolean;
  message?: { content?: unknown; stop_reason?: string | null };
};

export type StepResult = { content: unknown; isError: boolean };

export type Transcript = {
  results: Map<string, StepResult>;
  /** What it said after the last thing it was given, when that ended its turn. */
  answer: string | undefined;
};

export const textIn = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? (content as Block[])
          .map((block) => (block.type === "text" ? (block.text ?? "") : ""))
          .join("")
      : "";

/** Core was gone when Claude Code asked whether it may take the step, or when it called Workstation: nothing ran. */
export const neverRan = ({ content, isError }: StepResult): boolean =>
  isError &&
  // A command that did run says how it ended first, whatever it printed.
  !textIn(content).startsWith("Exit code ") &&
  /^PreToolUse:\S+ hook error|ECONNREFUSED|ECONNRESET|socket connection was closed/.test(
    textIn(content),
  );

export function parseTranscript(text: string): Transcript {
  const results = new Map<string, StepResult>();
  let said: string[] = [];
  let ended = false;
  for (const row of text.split("\n")) {
    if (row === "") continue;
    let line: Line;
    try {
      line = JSON.parse(row) as Line;
    } catch {
      // The last line may be cut off.
      continue;
    }
    if (line.isSidechain === true || line.message === undefined) continue;
    const { content } = line.message;
    const blocks = Array.isArray(content) ? (content as Block[]) : [];
    if (line.type === "user") {
      said = [];
      ended = false;
      for (const block of blocks)
        if (block.type === "tool_result" && block.tool_use_id !== undefined)
          results.set(block.tool_use_id, {
            content: block.content,
            isError: block.is_error === true,
          });
    } else if (line.type === "assistant") {
      const words = textIn(content);
      if (words !== "") said.push(words);
      ended = line.message.stop_reason === "end_turn";
      if (blocks.some((block) => block.type === "tool_use")) said = [];
    }
  }
  return {
    results,
    answer: ended && said.length > 0 ? said.join("\n\n") : undefined,
  };
}

/** The saved session; undefined when its file is gone. */
export async function readTranscript(
  path: string | undefined,
): Promise<Transcript | undefined> {
  if (path === undefined) return undefined;
  const text = await readFile(path, "utf8").catch(() => undefined);
  return text === undefined ? undefined : parseTranscript(text);
}
