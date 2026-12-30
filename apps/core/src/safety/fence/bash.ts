// Runs a small command the owner agreed to, such as a hook's, a widget's or a tool's, to its end or until it is stopped.
import { spawn } from "node:child_process";
import { fenced } from "./fence.ts";
import { held } from "./hold.ts";

const MOST_OUTPUT = 200_000;

type RunOptions = {
  cwd: string;
  signal: AbortSignal;
  input?: string;
  /** Added to Core's own environment. */
  env?: Readonly<Record<string, string>>;
  /** The project folder whose fence and limits hold it, when it runs elsewhere, and what it may change besides. */
  folder?: string;
  write?: readonly string[];
};

export const runBash = (command: string, options: RunOptions) =>
  runProgram("bash", ["-c", command], options);

export function runProgram(
  program: string,
  args: readonly string[],
  { cwd, signal, input = "", env = {}, folder = cwd, write = [] }: RunOptions,
): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    // A group of its own, so what it started ends with it.
    const child = spawn(
      ...held(fenced(program, args, { folder, write }), { folder }),
      {
        cwd,
        env: { ...process.env, ...env },
        detached: true,
      },
    );
    const end = () => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // It ended already.
      }
    };
    signal.addEventListener("abort", end);
    if (signal.aborted) end();
    let out = "";
    let err = "";
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      if (out.length < MOST_OUTPUT) out += text;
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      if (err.length < MOST_OUTPUT) err += text;
    });
    child.stdin.on("error", () => {}); // It need not read its input.
    child.stdin.end(input);
    child.on("error", reject);
    child.on("exit", end);
    child.on("close", (code) => {
      signal.removeEventListener("abort", end);
      resolve({ code, out, err });
    });
  });
}

/** Says how a command failed. */
export const endedWith = (code: number | null, err: string): string =>
  `It ended with code ${code}${err === "" ? "" : `: ${err}`}`;
