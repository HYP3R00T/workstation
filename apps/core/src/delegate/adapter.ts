// What an adapter for one installed coding agent provides: which programs to look for, the arguments for one task in
// the agent's own non-interactive mode, and a parser from its output lines to Workstation's events (protocol
// `delegate.ts`). Adapters read only the agent's output stream, never its login files; the agent signs in through its
// own flow.
//
// Agents with no adapter yet, as seen on 2026-12-11: Gemini CLI (`gemini -p --output-format stream-json`), OpenCode
// (`opencode run --format json`), Cursor (`cursor-agent -p --output-format stream-json`), Copilot CLI (`copilot -p`),
// Amp (`amp -x --stream-json`), Goose (`goose run -t`), Aider (`aider --message`, no JSON stream) and Pi (`pi -p --mode
// json`). None but Pi was installed here, so none was tested; each needs its own parser before it is offered.

import type {
  DelegateAgentId,
  DelegateEvent,
  DelegateMode,
} from "@workstation/protocol";

export type RunInput = {
  task: string;
  mode: DelegateMode;
  /** The agent's own session ID, to continue that session. */
  resume?: string | undefined;
  cwd: string;
};

export type DelegateAdapter = {
  id: DelegateAgentId;
  label: string;
  /** Program names to look for, first found wins. */
  binaries: readonly string[];
  args(input: RunInput): string[];
  /** A fresh parser for one run: it may keep state between lines. Lines that are not its JSON give no events. */
  parser(): (line: string) => DelegateEvent[];
  /** The arguments that open `sessionId` in the agent's own interactive interface, run in the same folder. */
  resume(sessionId: string): string[];
  /**
   * The variable that picks the agent's account and where its sessions are stored, when it has one. A session is
   * found again only under the same account, so a terminal command pins it when it is set.
   */
  accountEnv?: string;
  /** How `mode` maps to the agent's own flags, for the tool's description and the report. */
  modes: Record<DelegateMode, string>;
};

/** Parses one line of JSON, or gives `undefined` for anything else (a banner, a warning). */
export function json(line: string): Record<string, unknown> | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{")) return undefined;
  try {
    const value: unknown = JSON.parse(trimmed);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export const string = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
export const number = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** A short one-line summary of a tool's input: its command, path or pattern, else its first string. */
export function summarize(input: unknown): string | undefined {
  const fields = record(input);
  for (const key of [
    "command",
    "file_path",
    "path",
    "Path",
    "pattern",
    "url",
    "query",
    "description",
  ]) {
    const value = string(fields[key]);
    if (value !== undefined) return clip(value);
  }
  for (const value of Object.values(fields))
    if (typeof value === "string") return clip(value);
  return undefined;
}

export const clip = (text: string, max = 160): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};
