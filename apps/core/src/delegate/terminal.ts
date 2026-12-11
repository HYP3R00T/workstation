// Opening a delegated session in a terminal: the shell command the owner can copy, and a terminal window Core can
// open itself. Both resume the agent's session in its own interactive interface, in the folder it ran in. Tested on
// 2026-12-11: every agent resumes a finished print-mode session with its history, but none attaches to a run still
// going (Codex says the conversation is open in another app; Claude Code shows the session as far as it was written;
// Antigravity shows nothing of it yet), so the panel offers the terminal only once a run has ended.

import { execFileSync, spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { basename, delimiter, join } from "node:path";
import type { DelegateAdapter } from "./adapter.ts";
import { childEnv, findProgram } from "./discover.ts";

/** Quotes one word for a POSIX shell, only when it needs it. */
export function shellQuote(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word)
    ? word
    : `'${word.replaceAll("'", `'"'"'`)}'`;
}

/** The program as the owner would type it: its bare name when the PATH finds this same file first, else its path. */
function typed(program: string): string {
  const name = basename(program);
  for (const folder of (process.env.PATH ?? "").split(delimiter)) {
    if (folder === "") continue;
    const path = join(folder, name);
    try {
      accessSync(path, constants.X_OK);
    } catch {
      continue;
    }
    return path === program ? name : program;
  }
  return program;
}

/**
 * The account an agent runs as, pinned so the run and a later resume use the same one: the account variable when
 * Core has it, else, for Omarchy's account dispatcher, the home it would pick now. Empty for the default account.
 */
export function accountFor(
  adapter: DelegateAdapter,
  program: string,
): Record<string, string> {
  const name = adapter.accountEnv;
  if (name === undefined) return {};
  const set = process.env[name];
  if (set !== undefined && set !== "") return { [name]: set };
  if (!program.includes("/omarchy/agent-accounts/bin/")) return {};
  const provider = program.slice(program.lastIndexOf("/") + 1);
  try {
    const home = execFileSync("omarchy-agent-account-home", [provider], {
      timeout: 5_000,
      encoding: "utf8",
    }).trim();
    return home === "" ? {} : { [name]: home };
  } catch {
    return {};
  }
}

/** `cd <folder> && [ACCOUNT=home] <agent> <resume args>`. */
export function terminalCommand(options: {
  adapter: DelegateAdapter;
  program: string;
  cwd: string;
  sessionId: string;
  account: Readonly<Record<string, string>>;
}): string {
  const { adapter, program, cwd, sessionId, account } = options;
  return [
    "cd",
    shellQuote(cwd),
    "&&",
    ...Object.entries(account).map(
      ([key, value]) => `${key}=${shellQuote(value)}`,
    ),
    shellQuote(typed(program)),
    ...adapter.resume(sessionId).map(shellQuote),
  ].join(" ");
}

/** Core can open a terminal: an XDG terminal launcher, and a display to show it on. */
export function canOpenTerminal(): boolean {
  return (
    findProgram(["xdg-terminal-exec"]) !== undefined &&
    (process.env.WAYLAND_DISPLAY !== undefined ||
      process.env.DISPLAY !== undefined)
  );
}

/** Opens the owner's default terminal in `cwd`, running the agent with `args`. The window outlives Core's call. */
export function openTerminal(options: {
  program: string;
  args: readonly string[];
  cwd: string;
  account: Readonly<Record<string, string>>;
}): void {
  const launcher = findProgram(["xdg-terminal-exec"]);
  if (launcher === undefined) throw new Error("No terminal launcher.");
  const child = spawn(
    launcher,
    [`--dir=${options.cwd}`, "--", options.program, ...options.args],
    {
      cwd: options.cwd,
      env: { ...childEnv(), ...options.account },
      detached: true,
      stdio: "ignore",
    },
  );
  child.on("error", () => undefined);
  child.unref();
}
