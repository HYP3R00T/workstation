// What Claude Code's own steps may touch: the same as Workstation's tools for the same work. Its commands run inside the
// fence, and the files it reads and writes itself are checked before it opens them.
import { systemProgram } from "../../../base/shared/system-programs.ts";
import { fenced } from "../../../safety/fence/fence.ts";
import { free } from "../../../safety/fence/guard.ts";
import { fencedCommand, pathFor, whyStopped } from "../../engine/fenced-env.ts";
import { AGENT_ID } from "./names.ts";

type Input = Record<string, unknown>;
type Where = { folder: string; conversation: number };

const PATHS: Record<string, { name: string; change: boolean }> = {
  Read: { name: "file_path", change: false },
  Write: { name: "file_path", change: true },
  Edit: { name: "file_path", change: true },
  NotebookEdit: { name: "notebook_path", change: true },
};

/** A secret under one of these names would change Claude Code itself: it gets another, which a command's shell undoes. */
const TAKEN = /^(CLAUDE|ANTHROPIC|MCP_|BASH_|ENABLE_|NODE_|HOME$|PATH$|SHELL$)/;
const ASIDE = "WORKSTATION_KEPT_";

export const besideClaude = (
  secrets: Readonly<Record<string, string>>,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(secrets).map(([name, value]) => [
      TAKEN.test(name) ? ASIDE + name : name,
      value,
    ]),
  );

/**
 * What a command leaves running is ended with its group, so it gets one apart from Claude Code's own shell; and it ends
 * when that shell does, as when the person stops the work.
 */
function apart(command: string, where: Where): string[] {
  const setsid = systemProgram("setsid");
  const setpriv = systemProgram("setpriv");
  return setsid === undefined || setpriv === undefined
    ? fenced("bash", ["-c", command], where).flat()
    : [
        ...[setsid, "--wait", setpriv, "--pdeathsig", "TERM"],
        ...fencedCommand(command, where),
      ];
}

const quoted = (word: string) => `'${word.replaceAll("'", "'\\''")}'`;

/** How a command that failed says so in its output, where it may not end with its own code. */
const FAILED = /\[It ended with exit code \d+\.\]\s*$/;
export const failedIn = (text: string): boolean => FAILED.test(text);

export async function readyStep(
  tool: string,
  input: Input,
  where: Where,
  given: {
    secrets: Readonly<Record<string, string>>;
    /** A hook may change what it prints. */
    looked: boolean;
    shorten: (command: string) => Promise<string | undefined>;
  },
): Promise<Input> {
  const path = PATHS[tool];
  if (path !== undefined) {
    const { at, rule } = pathFor(String(input[path.name] ?? ""), where);
    await free(at, { change: path.change, rule });
    return { ...input, [path.name]: at };
  }
  // It gives names alone, of what is in a folder that may be read.
  if (tool === "Glob") {
    const pattern = String(input.pattern ?? "");
    if (/^[/~]|(^|\/)\.\.(\/|$)/.test(pattern))
      throw new Error("Give the folder as `path` and a pattern inside it.");
    const { at, rule } = pathFor(String(input.path ?? where.folder), where);
    await free(at, { change: false, rule });
    return { ...input, path: at };
  }
  // Only Workstation moves work to the background, when the person writes (session.ts).
  if (tool === "Agent") return { ...input, run_in_background: false };
  // By a name it would also reach the person's own sessions of Claude Code, outside Workstation.
  if (tool === "SendMessage" && !AGENT_ID.test(String(input.to ?? "")))
    throw new Error("Give `to` the agentId of an agent you started here.");
  if (tool !== "Bash") return input;
  const asked = String(input.command ?? "");
  const command = (await given.shorten(asked)) ?? asked;
  const names = Object.keys(given.secrets);
  const back = names
    .filter((name) => TAKEN.test(name))
    .map((name) => `export ${name}="$${ASIDE}${name}"; `)
    .join("");
  const line = apart(back + command, where)
    .map(quoted)
    .join(" ");
  return {
    ...input,
    // What Claude Code calls it when it ends in the background: without one it gives the line below, fence and all.
    description: input.description ?? asked.trim().split("\n")[0]?.slice(0, 80),
    run_in_background: false,
    // Claude Code lets nobody change what a failed command printed, so one that could print a secret, or that a hook looks at, does not fail.
    command:
      names.length === 0 && !given.looked
        ? line
        : `${line} || echo "[It ended with exit code $?.]"`,
  };
}

/** What the fence had to do with it, for the model to ask instead of looking for a way round. */
export const aboutFence = (
  tool: string,
  input: Input,
  said: string,
  since: number,
  where: Where,
): string | undefined =>
  tool === "Bash"
    ? whyStopped(
        String(input.command ?? ""),
        said.replaceAll("\\n", "\n").slice(-2000),
        since,
        where,
      )
    : undefined;

/** Makes the input a step runs with. It may have to wait first, which `say` then tells whoever watches it. */
export type Prepare = (
  tool: string,
  input: Record<string, unknown>,
  say?: (line: string) => void,
) => Promise<Record<string, unknown>>;
