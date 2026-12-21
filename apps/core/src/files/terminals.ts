// The owner's own shells, for the web app's terminal panel: each one a pseudo-terminal on Core's machine, running the
// owner's login shell in a folder they chose. Output is kept (the last part) so a page that opens later, or reloads,
// sees what came before. They end with Core.

import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute } from "node:path";
import type { TerminalInfo } from "@workstation/protocol";
import { type IPty, spawn } from "node-pty";

/** How much of a shell's output is kept for a page that opens it later. */
const KEEP_BYTES = 256 * 1024;
/** At most this many shells at once. */
export const MOST_TERMINALS = 16;
/** How long a shell has to end after the hang-up before it is killed outright. */
const HANGUP_GRACE_MS = 1_000;

export type TerminalEvent =
  | { type: "output"; data: string }
  | { type: "exit"; exitCode: number };

type Shell = {
  info: TerminalInfo;
  pty: IPty;
  kept: string;
  listeners: Set<(event: TerminalEvent) => void>;
  /** Settles once the shell's process has ended. */
  exited: Promise<void>;
};

export class TerminalError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class Terminals {
  readonly #shells = new Map<string, Shell>();
  readonly #home: string;
  readonly #program: string;

  constructor(options: { home?: string; shell?: string } = {}) {
    this.#home = options.home ?? homedir();
    this.#program = options.shell ?? process.env.SHELL ?? "/bin/bash";
  }

  list(): TerminalInfo[] {
    return [...this.#shells.values()].map((shell) => shell.info);
  }

  async create(input: {
    cwd?: string | undefined;
    cols: number;
    rows: number;
    run?: { command: string; title: string } | undefined;
  }): Promise<TerminalInfo> {
    if (
      [...this.#shells.values()].filter((s) => s.info.exitCode === undefined)
        .length >= MOST_TERMINALS
    )
      throw new TerminalError(
        409,
        `At most ${MOST_TERMINALS} terminals can be open.`,
      );
    const cwd = await this.#folder(input.cwd);
    const id = randomUUID();
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env))
      if (value !== undefined) env[key] = value;
    env.TERM = "xterm-256color";
    env.COLORTERM = "truecolor";
    const pty = spawn(this.#program, ["-l"], {
      name: "xterm-256color",
      cols: input.cols,
      rows: input.rows,
      cwd,
      env,
    });
    let ended = (): void => {};
    const shell: Shell = {
      info: {
        id,
        cwd,
        shell: basename(this.#program),
        ...(input.run === undefined ? {} : { title: input.run.title }),
        createdAt: Date.now(),
      },
      pty,
      kept: "",
      listeners: new Set(),
      exited: new Promise<void>((resolve) => {
        ended = resolve;
      }),
    };
    pty.onData((data) => {
      shell.kept = (shell.kept + data).slice(-KEEP_BYTES);
      for (const listener of shell.listeners)
        listener({ type: "output", data });
    });
    pty.onExit(({ exitCode }) => {
      shell.info = { ...shell.info, exitCode };
      for (const listener of shell.listeners)
        listener({ type: "exit", exitCode });
      ended();
    });
    this.#shells.set(id, shell);
    // Typed as the first line: the shell reads it once its start-up files have run.
    if (input.run !== undefined) pty.write(`${input.run.command}\r`);
    return shell.info;
  }

  /** Follows a shell: first what it has written so far, then each new piece. Returns how to stop following. */
  follow(id: string, listener: (event: TerminalEvent) => void): () => void {
    const shell = this.#get(id);
    if (shell.kept !== "") listener({ type: "output", data: shell.kept });
    if (shell.info.exitCode !== undefined)
      listener({ type: "exit", exitCode: shell.info.exitCode });
    shell.listeners.add(listener);
    return () => shell.listeners.delete(listener);
  }

  write(id: string, data: string): void {
    const shell = this.#get(id);
    if (shell.info.exitCode === undefined) shell.pty.write(data);
  }

  resize(id: string, cols: number, rows: number): void {
    const shell = this.#get(id);
    if (shell.info.exitCode === undefined) shell.pty.resize(cols, rows);
  }

  /**
   * Ends a shell and forgets it at once; the promise settles when its process has ended. An interactive shell can
   * live through the hang-up (one that arrives while it runs a command is sometimes lost), and a live one keeps
   * Core's process from exiting, so a shell still there after a grace period is killed outright.
   */
  close(id: string): Promise<void> {
    const shell = this.#get(id);
    shell.listeners.clear();
    this.#shells.delete(id);
    if (shell.info.exitCode !== undefined) return Promise.resolve();
    shell.pty.kill("SIGHUP");
    const kill = setTimeout(() => {
      try {
        shell.pty.kill("SIGKILL");
      } catch {
        // Already gone.
      }
    }, HANGUP_GRACE_MS);
    return shell.exited.finally(() => clearTimeout(kill));
  }

  /** Ends every shell; settles when all their processes have ended. */
  async closeAll(): Promise<void> {
    await Promise.all([...this.#shells.keys()].map((id) => this.close(id)));
  }

  #get(id: string): Shell {
    const shell = this.#shells.get(id);
    if (shell === undefined) throw new TerminalError(404, "No such terminal.");
    return shell;
  }

  /** The folder asked for when it exists, else the owner's home. */
  async #folder(asked: string | undefined): Promise<string> {
    if (asked === undefined || !isAbsolute(asked)) return this.#home;
    const found = await stat(asked).catch(() => undefined);
    return found?.isDirectory() === true ? asked : this.#home;
  }
}
