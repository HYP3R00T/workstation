// What the stand-in for Claude Code (fake-claude.ts) prints and saves that needs nothing of its own state.
import {
  type ExecFileException,
  execFile,
  execFileSync,
} from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

export type Input = Record<string, unknown>;

export const print = (line: unknown) =>
  process.stdout.write(`${JSON.stringify(line)}\n`);

export const words = (content: unknown): string =>
  typeof content === "string"
    ? content
    : (content as { text?: string }[]).map(({ text = "" }) => text).join("\n");

/** Sums its session up, unless a hook holds it up, and gives what the hooks that run a command say as it goes on. */
export async function sumsUp(
  asks: (event: string, more: Input) => Promise<{ decision?: string }>,
  hooks: Record<string, { hooks: { command: string }[] }[]> = {},
): Promise<string> {
  if ((await asks("PreCompact", { trigger: "auto" })).decision === "block")
    return "";
  const said = (hooks.SessionStart ?? [])
    .flatMap((group) => group.hooks)
    .map(({ command }) => execFileSync("sh", ["-c", command]).toString());
  await asks("PostCompact", { compact_summary: "They spoke of a boat." });
  return said.join("");
}

/** A helper's own session, as Claude Code saves it: what it was asked, and one answer in two lines, with its cost. */
export function spends(
  transcript: string,
  id: string,
  agent: string,
  description: string,
  prompt: string,
): void {
  const folder = join(transcript.replace(/\.jsonl$/, ""), "subagents");
  mkdirSync(folder, { recursive: true });
  const line = (type: string, message: Input) =>
    `${JSON.stringify({ type, isSidechain: true, timestamp: new Date().toISOString(), message })}\n`;
  const answer = (block: Input) =>
    line("assistant", {
      id: `msg_${id}`,
      model: "claude-haiku-5-5-20260101",
      content: [block],
      stop_reason: "tool_use",
      usage: {
        input_tokens: 100,
        output_tokens: 20,
        cache_read_input_tokens: 1000,
        cache_creation_input_tokens: 200,
      },
    });
  const path = join(folder, `agent-${agent}`);
  writeFileSync(
    `${path}.meta.json`,
    JSON.stringify({ description, toolUseId: id }),
  );
  appendFileSync(
    `${path}.jsonl`,
    line("user", { content: prompt }) +
      answer({ type: "text", text: "I'll look at it first." }) +
      answer({
        ...{ type: "tool_use", id: `${id}-look`, name: "Bash" },
        input: { command: "ls", description: "Look around" },
      }),
  );
}

/** Says how much of the plan is used, as Claude Code does after a model's response that changed it. */
export function limits(used: number): void {
  const resetsAt = Math.ceil(Date.now() / 3_600_000) * 3600 + 3600;
  print({
    type: "rate_limit_event",
    rate_limit_info: {
      status: "allowed",
      rateLimitType: "five_hour",
      resetsAt,
      unifiedWindows: {
        five_hour: { utilization: used, resetsAt },
        seven_day: { utilization: 0.4, resetsAt },
      },
    },
  });
}

/** Runs a command, which ends with this program as one of the real one's does. */
export function shell(
  command: string,
  ended: (error: ExecFileException | null, out: string, errors: string) => void,
): void {
  const child = execFile("bash", ["-c", command], (error, out, errors) => {
    process.off("SIGTERM", stop);
    ended(error, out, errors);
  });
  const stop = () => {
    child.kill("SIGTERM");
    process.exit(143);
  };
  process.on("SIGTERM", stop);
}

/** Reads or writes a file, for the steps that do. */
export function withFile(
  name: string,
  { file_path: path, content }: Input,
): { content: string; is_error: boolean } | undefined {
  if (name === "Write") {
    writeFileSync(String(path), String(content));
    return { content: "File written.", is_error: false };
  }
  return name === "Read"
    ? { content: readFileSync(String(path), "utf8"), is_error: false }
    : undefined;
}
