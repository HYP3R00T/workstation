// The Core that runs on a machine folder, for programs apart from it that stop, start or replace it: an update
// (update.ts), a restore (cli/backup.ts), a restart (cli/workstation.ts). What they start on a checkout, whose hooks,
// settings and scripts an agent can change, runs inside the fence all the same (`fenceFor`).
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  utimesSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { systemProgram } from "../../base/shared/system-programs.ts";
import {
  type DataFolder,
  guardedOf,
  type Home,
  resolveDataFolder,
} from "../../base/storage/home.ts";
import { fenced, openFence } from "../../safety/fence/fence.ts";
import { guard } from "../../safety/fence/guard.ts";
import { connect } from "./client.ts";
import { isService, startService } from "./service.ts";

export type Outcome = {
  ok: boolean;
  step: string;
  detail: string;
  from?: string;
  to?: string;
  reverted?: boolean;
};

export type Running = {
  pid: number;
  url: string;
  /** Under `node --watch`, which restarts Core itself when its files change. */
  watched: boolean;
  /** The systemd service of Start at login. */
  service: boolean;
  command: string[];
  cwd: string;
  env: Record<string, string>;
};

/**
 * Waits before looking again at something that takes its time. Tests that stop and start hundreds of Cores look more
 * often (WORKSTATION_LOOK_MS); how long is waited in all stays the same.
 */
export const untilNextLook = (usual: number): Promise<void> => {
  const { WORKSTATION_LOOK_MS: sooner } = process.env;
  return new Promise((done) =>
    setTimeout(done, sooner === undefined ? usual : Number(sooner)),
  );
};

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Whether a program from this folder runs, such as a Node of a version from before. */
export function isInUse(folder: string): boolean {
  if (process.platform !== "linux") return false;
  return readdirSync("/proc").some((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    try {
      return readlinkSync(`/proc/${pid}/exe`).startsWith(`${folder}/`);
    } catch {
      return false;
    }
  });
}

/** Opens the fence for a program that runs apart from Core. Before the first `git`. */
export async function fenceFor(home: Home): Promise<void> {
  guard(guardedOf(home, await dataFolderOf(home, runningCore(home))));
  await openFence();
}

/** Runs a program on a checkout, inside the fence, and gives what it printed. Throws with its output when it fails. */
export const inFence = (
  program: string,
  args: string[],
  options: {
    cwd?: string;
    timeout?: number;
    env?: NodeJS.ProcessEnv;
  } = {},
) =>
  execFileSync(...fenced(program, args), {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  }).trim();

export const git = (cwd: string, args: string[]) =>
  inFence("git", ["-C", cwd, ...args]);

/** The last lines of a failed command's output, for a report. */
export function tail(error: unknown): string {
  const output = error as {
    stdout?: Buffer | string;
    stderr?: Buffer | string;
  };
  const text = `${output.stdout?.toString() ?? ""}\n${output.stderr?.toString() ?? ""}`;
  const lines = text.trim().split("\n").filter(Boolean);
  return (
    lines.slice(-15).join("\n") ||
    (error instanceof Error ? error.message : String(error))
  ).slice(-1500);
}

/** The Core running on this machine folder, as /proc describes it, so it can be started again the same way. */
export function runningCore(home: Home): Running | undefined {
  try {
    const { pid, url } = JSON.parse(readFileSync(home.running, "utf8")) as {
      pid: number;
      url: string;
    };
    if (!alive(pid)) return undefined;
    const command = readFileSync(`/proc/${pid}/cmdline`, "utf8")
      .split("\0")
      .filter(Boolean);
    const env = Object.fromEntries(
      readFileSync(`/proc/${pid}/environ`, "utf8")
        .split("\0")
        .filter(Boolean)
        .map((entry) => {
          const at = entry.indexOf("=");
          return [entry.slice(0, at), entry.slice(at + 1)];
        }),
    );
    return {
      pid,
      url,
      watched: env.WATCH_REPORT_DEPENDENCIES !== undefined,
      service: isService(pid, env),
      command,
      cwd: readlinkSync(`/proc/${pid}/cwd`),
      env,
    };
  } catch {
    return undefined;
  }
}

/** The owner's folder a Core uses: its own environment's choice when it is running, otherwise this process's. */
export function dataFolderOf(
  home: Home,
  core: Running | undefined,
  userHome = homedir(),
): Promise<DataFolder> {
  return resolveDataFolder(
    home,
    userHome,
    core === undefined
      ? process.env.WORKSTATION_DATA
      : core.env.WORKSTATION_DATA,
  );
}

/** Stops Core gracefully: SIGTERM lets running turns end (90 s by default), then it is killed. */
export async function stopCore(core: Pick<Running, "pid">): Promise<void> {
  if (!alive(core.pid)) return;
  process.kill(core.pid, "SIGTERM");
  const deadline = Date.now() + 150_000;
  while (alive(core.pid) && Date.now() < deadline) await untilNextLook(500);
  if (alive(core.pid)) process.kill(core.pid, "SIGKILL");
}

/**
 * The start of a command that gives what it runs a group of processes of its own: Core does not end, and is not picked
 * when memory runs out, with the terminal or app it was started from.
 */
function ownScope(): string[] {
  const program = systemProgram("systemd-run");
  if (program === undefined) return [];
  const scope = ["--user", "--scope", "--quiet", "--collect"];
  try {
    execFileSync(program, [...scope, "true"], {
      stdio: "ignore",
      timeout: 5000,
    });
    return [program, ...scope, "--"];
  } catch {
    return [];
  }
}

/** Starts Core the way `core` was started: `node --watch` by touching its entry file, the service through systemd, otherwise the same command, whose process it gives. */
export function launch(
  core: Omit<Running, "pid" | "url">,
  home: Home,
): ChildProcess | undefined {
  if (core.watched) {
    const entry = core.command.find((arg) => arg.endsWith("main.ts"));
    if (entry === undefined)
      throw new Error("Core's entry file is not on its command line.");
    const now = new Date();
    utimesSync(resolve(core.cwd, entry), now, now);
    return undefined;
  }
  if (core.service) {
    startService();
    return undefined;
  }
  let log: number | "ignore" = "ignore";
  try {
    mkdirSync(home.logs, { recursive: true });
    log = openSync(join(home.logs, "core-restart.log"), "a", 0o600);
  } catch {
    // A full disk: Core starts all the same.
  }
  const [command, ...args] = [...ownScope(), ...core.command];
  if (command === undefined) throw new Error("Core's command line is empty.");
  const child = spawn(command, args, {
    cwd: core.cwd,
    env: core.env,
    detached: true,
    stdio: ["ignore", log, log],
  });
  child.unref();
  return child;
}

/** Undefined when a Core other than `before`, if there was one, runs on this machine folder, answers HTTP and loads its conversations. */
export async function healthy(
  home: Home,
  before?: Pick<Running, "pid">,
  timeoutMs = 4 * 60 * 1000,
  /** Whether what was started ended already. */
  ended = () => false,
): Promise<string | undefined> {
  const deadline = Date.now() + timeoutMs;
  let last = "Core did not start.";
  while (Date.now() < deadline) {
    await untilNextLook(250);
    const now = runningCore(home);
    if (now === undefined) {
      last = "No Core is running.";
      if (ended()) return "Core stopped while it started.";
      continue;
    }
    if (now.pid === before?.pid) {
      last = "Core has not restarted yet.";
      continue;
    }
    try {
      const client = await connect(home.root);
      try {
        const { status, body } = await client.request<{
          conversations?: unknown;
        }>("GET", "/api/workspace");
        if (status !== 200) {
          last = `GET /api/workspace answered ${status}.`;
          continue;
        }
        if (Array.isArray(body?.conversations)) return undefined;
        last = "The workspace came back without conversations.";
      } finally {
        await client.close();
      }
    } catch (error) {
      last = `Core did not answer: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  return last;
}
