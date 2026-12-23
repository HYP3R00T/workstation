// Moving a running Workstation to other code safely, for anything that changes the checkout Core runs from: an update
// to a release (cli/update.ts), a merge of the dev branch (scripts/merge-dev.ts), or a plain restart (cli/restart.ts).
// These run apart from Core, because they stop it. What they start on the checkout, whose hooks, settings and scripts an
// agent can change, runs inside the fence all the same (`fenceFor`).
//
//   1. Snapshot the owner's conversation store (VACUUM INTO, consistent while Core writes): a newer Pi Durable may
//      upgrade the store, and older code cannot open an upgraded one, so moving back needs the copy.
//   2. Move the checkout's branch to the new commit (`git merge --ff-only`: never forced, refused over uncommitted
//      changes), then prepare it: install its dependencies and build the web app.
//   3. Restart Core gracefully (it finishes running turns first) and check its health: a new process, HTTP up, the
//      conversations load.
//   4. If it is not healthy: stop it, put the snapshot back, move the branch back (`git reset --keep`), prepare that
//      and start again.
import { execFileSync, spawn } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  utimesSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fenced, openFence } from "../fence/fence.ts";
import { guard } from "../fence/guard.ts";
import {
  type DataFolder,
  guardedOf,
  type Home,
  resolveDataFolder,
  resolveHome,
} from "../storage/home.ts";
import { connect } from "./client.ts";
import { isService, startService } from "./service.ts";

export type Outcome = {
  ok: boolean;
  step: string;
  detail: string;
  from?: string;
  to?: string;
  reverted?: boolean;
  snapshot?: string;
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

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Opens the fence for a program that runs apart from Core. Before the first `git`. */
export async function fenceFor(home: Home): Promise<void> {
  guard(guardedOf(home, await dataFolderOf(home, runningCore(home))));
  await openFence();
}

/** Runs a program on a checkout, inside the fence, and gives what it printed. Throws with its output when it fails. */
export const inFence = (
  program: string,
  args: string[],
  options: { cwd?: string; timeout?: number } = {},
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
    const { pid, url } = JSON.parse(readFileSync(home.discovery, "utf8")) as {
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
export async function stopCore(core: Running): Promise<void> {
  if (!alive(core.pid)) return;
  process.kill(core.pid, "SIGTERM");
  for (let waited = 0; alive(core.pid) && waited < 150_000; waited += 500)
    await sleep(500);
  if (alive(core.pid)) process.kill(core.pid, "SIGKILL");
}

/** Starts Core the way `core` was started: `node --watch` by touching its entry file, the service through systemd, otherwise the same command. */
export function launch(core: Running, home: Home): void {
  if (core.watched) {
    const entry = core.command.find((arg) => arg.endsWith("main.ts"));
    if (entry === undefined)
      throw new Error("Core's entry file is not on its command line.");
    const now = new Date();
    utimesSync(resolve(core.cwd, entry), now, now);
    return;
  }
  if (core.service) {
    startService();
    return;
  }
  mkdirSync(home.logs, { recursive: true });
  const log = openSync(join(home.logs, "core-restart.log"), "a", 0o600);
  const [command, ...args] = core.command;
  if (command === undefined) throw new Error("Core's command line is empty.");
  spawn(command, args, {
    cwd: core.cwd,
    env: core.env,
    detached: true,
    stdio: ["ignore", log, log],
  }).unref();
}

/** Restarts Core gracefully. Under `node --watch` the watcher stops it (SIGTERM) and starts it again. */
export async function restart(core: Running, home: Home): Promise<void> {
  if (!core.watched) await stopCore(core);
  launch(core, home);
}

/** Undefined when a Core other than `before` runs on this machine folder, answers HTTP and loads its conversations. */
export async function healthy(
  home: Home,
  before: Running,
  timeoutMs = 4 * 60 * 1000,
): Promise<string | undefined> {
  const deadline = Date.now() + timeoutMs;
  let last = "Core did not start.";
  while (Date.now() < deadline) {
    await sleep(2000);
    const now = runningCore(home);
    if (now === undefined) {
      last = "No Core is running.";
      continue;
    }
    if (now.pid === before.pid) {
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

/** Installs the checkout's dependencies and builds the web app Core serves; throws with the output on failure. */
function prepareCheckout(repo: string): void {
  for (const args of [
    ["install", "--frozen-lockfile", "--prefer-offline"],
    ["--filter", "@workstation/web", "build"],
  ])
    inFence("pnpm", args, { cwd: repo, timeout: 30 * 60 * 1000 });
}

/** How many snapshots `state/snapshots/` keeps; older ones are removed. */
const KEEP_SNAPSHOTS = 5;

/** A consistent copy of the conversation store in `state/snapshots/`, or undefined when there is no store yet. */
export function snapshotData(
  data: DataFolder,
  label: string,
): string | undefined {
  if (!existsSync(data.durable)) return undefined;
  const folder = join(data.state, "snapshots");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const path = join(
    folder,
    `${stamp}-${label.replace(/[^\w.-]/g, "_")}.sqlite`,
  );
  const db = new DatabaseSync(data.durable, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${path.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
  const all = readdirSync(folder)
    .filter((name) => name.endsWith(".sqlite"))
    .sort();
  for (const old of all.slice(0, -KEEP_SNAPSHOTS))
    rmSync(join(folder, old), { force: true });
  return path;
}

/** Puts a snapshot back as the conversation store. Core must be stopped. */
export function restoreData(data: DataFolder, snapshot: string): void {
  for (const suffix of ["-wal", "-shm"])
    rmSync(`${data.durable}${suffix}`, { force: true });
  copyFileSync(snapshot, data.durable);
}

/**
 * Moves `repo`'s checked-out branch to `target` and Core onto it, with a snapshot to move back to; see the top of this
 * file. `what` names the change in the report, such as "Updated to 0.2.0".
 */
export async function swapTo(options: {
  repo: string;
  target: string;
  what: string;
  home?: Home;
  /** Readies a checkout after it moved; prepareCheckout unless given. */
  prepare?: (repo: string) => void;
}): Promise<Outcome> {
  const { repo, target, what } = options;
  const home = options.home ?? resolveHome();
  const prepare = options.prepare ?? prepareCheckout;
  await fenceFor(home);
  const from = git(repo, ["rev-parse", "HEAD"]);
  const core = runningCore(home);
  const data = await dataFolderOf(home, core);
  let snapshot: string | undefined;
  try {
    snapshot = snapshotData(data, from.slice(0, 10));
  } catch (error) {
    return {
      ok: false,
      step: "snapshot",
      detail: `Could not snapshot ${data.durable}, so nothing was changed:\n${tail(error)}`,
      from,
      to: target,
    };
  }
  const kept = snapshot === undefined ? {} : { snapshot };
  try {
    git(repo, ["merge", "--ff-only", target]);
  } catch (error) {
    return {
      ok: false,
      step: "fast-forward",
      detail: `The checkout could not move to ${target.slice(0, 10)}:\n${tail(error)}`,
      from,
      to: target,
      ...kept,
    };
  }
  try {
    prepare(repo);
  } catch (error) {
    git(repo, ["reset", "--keep", from]);
    let back = "";
    try {
      prepare(repo);
    } catch (again) {
      back = ` Preparing the previous commit failed too:\n${tail(again)}`;
    }
    return {
      ok: false,
      step: "prepare",
      detail: `Could not prepare ${target.slice(0, 10)}, so the checkout went back to ${from.slice(0, 10)} and Core was left running:\n${tail(error)}${back}`,
      from,
      to: target,
      reverted: true,
      ...kept,
    };
  }
  if (core === undefined)
    return {
      ok: true,
      step: "done",
      detail: `${what}. No Core was running, so none was restarted.`,
      from,
      to: target,
      ...kept,
    };
  await restart(core, home);
  const problem = await healthy(home, core);
  if (problem === undefined)
    return {
      ok: true,
      step: "done",
      detail: `${what}; Core restarted and is healthy.`,
      from,
      to: target,
      ...kept,
    };

  // Move back: stop whatever runs, put the data back, then the code, and start again.
  const now = runningCore(home);
  if (now !== undefined) await stopCore(now);
  if (snapshot !== undefined) restoreData(data, snapshot);
  git(repo, ["reset", "--keep", from]);
  let prepared = "";
  try {
    prepare(repo);
  } catch (error) {
    prepared = ` Preparing it failed:\n${tail(error)}`;
  }
  launch(core, home);
  const again = await healthy(home, now ?? core);
  return {
    ok: false,
    step: "health",
    detail: `Core was not healthy after the change (${problem}). The checkout went back to ${from.slice(0, 10)}${snapshot === undefined ? "" : " and the conversations to the snapshot taken before"}; ${again === undefined ? "Core is healthy again." : `Core is still not healthy: ${again}`}${prepared}`,
    from,
    to: target,
    reverted: true,
    ...kept,
  };
}
