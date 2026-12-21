// Running one delegated task: the agent starts in its own process group, its output lines become events through its
// adapter's parser, and stopping kills the whole group, first with SIGTERM, then SIGKILL. The group is killed when the
// agent ends too, so a command it left running in the background does not outlive it (agents have been seen to leave
// such children, docs/discovery/vendor-cli-subagents.md). The final event, not the exit code, says whether it worked.

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { DelegateEvent, DelegateUsage } from "@workstation/protocol";

export type RunOptions = {
  program: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  parse: (line: string) => DelegateEvent[];
  onEvent: (event: DelegateEvent) => void;
  signal?: AbortSignal | undefined;
  /** How long SIGTERM gets before SIGKILL. */
  graceMs?: number;
};

export type RunOutcome = {
  ok: boolean;
  /** The agent's answer, or why there is none. */
  text: string;
  sessionId?: string;
  usage?: DelegateUsage;
  stopped: boolean;
  exitCode: number | null;
  /** The end of what it wrote to stderr, for a run that ended without a final event. */
  stderr: string;
};

/** Process groups still running, killed if Core exits first. */
const live = new Set<number>();
let hooked = false;
function killAllOnExit(): void {
  if (hooked) return;
  hooked = true;
  process.once("exit", () => {
    for (const pgid of live) killGroup(pgid, "SIGKILL");
  });
}

function killGroup(pgid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pgid, signal);
  } catch {}
}

const STDERR_KEEP = 4_000;

export function runDelegate(options: RunOptions): Promise<RunOutcome> {
  killAllOnExit();
  return new Promise((resolve) => {
    let sessionId: string | undefined;
    let result: Extract<DelegateEvent, { type: "result" }> | undefined;
    const errors: string[] = [];
    let text = "";
    let stderr = "";
    let stopped = false;
    let killTimer: NodeJS.Timeout | undefined;

    const child = spawn(options.program, options.args, {
      cwd: options.cwd,
      env: options.env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const pgid = child.pid;
    if (pgid !== undefined) live.add(pgid);

    const emit = (event: DelegateEvent) => {
      if (event.type === "session") sessionId = event.sessionId;
      else if (event.type === "result") result = event;
      else if (event.type === "error") errors.push(event.message);
      else if (event.type === "text")
        text = event.delta ? text + event.text : event.text;
      options.onEvent(event);
    };

    const stop = () => {
      if (pgid === undefined || stopped) return;
      stopped = true;
      killGroup(pgid, "SIGTERM");
      killTimer = setTimeout(
        () => killGroup(pgid, "SIGKILL"),
        options.graceMs ?? 3_000,
      );
      killTimer.unref();
    };
    if (options.signal?.aborted) stop();
    options.signal?.addEventListener("abort", stop, { once: true });

    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      for (const event of options.parse(line)) emit(event);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-STDERR_KEEP);
    });

    // When the agent itself exits, end its group, so a child still holding stdout open cannot keep the run alive.
    child.on("exit", () => {
      if (pgid !== undefined) killGroup(pgid, "SIGKILL");
    });
    let spawnError: Error | undefined;
    child.on("error", (error) => {
      spawnError = error;
    });
    // `close` comes after stdout has ended, so every line is parsed by then.
    child.on("close", (code) => {
      options.signal?.removeEventListener("abort", stop);
      if (killTimer !== undefined) clearTimeout(killTimer);
      if (pgid !== undefined) {
        // Whatever it left behind in its group goes with it.
        killGroup(pgid, "SIGKILL");
        live.delete(pgid);
      }
      const base = {
        stopped,
        exitCode: code,
        stderr: stderr.trim(),
        ...(sessionId === undefined ? {} : { sessionId }),
      };
      if (spawnError !== undefined)
        return resolve({
          ...base,
          ok: false,
          text: `Could not start ${options.program}: ${spawnError.message}`,
        });
      if (stopped)
        return resolve({ ...base, ok: false, text: text || "Stopped." });
      if (result !== undefined)
        return resolve({
          ...base,
          ok: result.ok,
          text: result.text || text,
          ...(result.usage === undefined ? {} : { usage: result.usage }),
        });
      resolve({
        ...base,
        ok: false,
        text:
          [...errors, text].filter((part) => part !== "").join("\n") ||
          `It ended without a final result (exit code ${code}).`,
      });
    });
  });
}
