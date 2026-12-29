// Core as a program of its own, for what only the end of a process shows.
import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { until } from "./helpers.ts";

const MAIN = fileURLToPath(new URL("../main.ts", import.meta.url));

export type CoreProcess = {
  child: ChildProcess;
  /** What it printed so far. */
  output(): string;
  /** Its address, once it listens. */
  url(): Promise<string>;
  /** How it ended, once it has. */
  ended: Promise<number | null>;
  stop(): Promise<void>;
};

export function coreProcess(
  home: string,
  args: readonly string[] = [],
  env: Readonly<Record<string, string>> = {},
): CoreProcess {
  const child = spawn(process.execPath, [MAIN, "--port", "0", ...args], {
    env: {
      ...process.env,
      WORKSTATION_HOME: home,
      WORKSTATION_SCRIPTED: "1",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      output += chunk;
    });
  const ended = new Promise<number | null>((done) => {
    child.once("exit", (code) => done(code));
  });
  return {
    child,
    output: () => output,
    ended,
    url: () =>
      until(
        () => {
          if (child.exitCode !== null)
            throw new Error(`Core ended with ${child.exitCode}:\n${output}`);
          return /listening on (http:\/\/\S+)/.exec(output)?.[1];
        },
        15_000,
        "Core to listen",
      ),
    stop: async () => {
      if (child.exitCode === null) child.kill("SIGKILL");
      await ended;
    },
  };
}
