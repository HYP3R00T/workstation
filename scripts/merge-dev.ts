// Merges Workstation's dev branch (athena/dev) into the branch its main folder has checked out, safely, and restarts
// Core on the result. Athena schedules it with admin_merge once the owner says so; the owner can run it too:
//
//   node scripts/merge-dev.ts [--repo <main folder>] [--home <data home>] [--work <ledger row>]
//
// 1. Merges the dev branch into the main branch in a temporary worktree, so the main folder is untouched until it
//    passes; a conflict stops here.
// 2. Runs the checks there: install, typecheck, tests, web build. A failure stops here, with the tail of its output.
// 3. Fast-forwards the main folder's branch to the checked merge (`git merge --ff-only`: never forced, and refused if
//    it would overwrite uncommitted changes there).
// 4. Restarts Core gracefully: under `node --watch` by touching its entry file; otherwise SIGTERM (Core finishes
//    running turns first) and the same command started again. Then a health check: a new process, HTTP up, the
//    conversations load.
// 5. If Core does not come back healthy, moves the branch back (`git reset --keep`) and restarts again.
//
// Every run appends one JSON line to `<home>/core/merges.jsonl`, prints it, and settles the ledger row given with
// --work. Only one merge runs at a time.
import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readlinkSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { connect } from "../apps/core/src/cli/client.ts";

const DEV_BRANCH = "athena/dev";

const { values } = parseArgs({
  options: {
    repo: { type: "string" },
    home: { type: "string" },
    work: { type: "string" },
  },
});
const home = resolve(
  values.home ??
    process.env.WORKSTATION_HOME ??
    join(homedir(), ".workstation"),
);
const report = join(home, "core", "merges.jsonl");
const lockFile = join(home, "core", "merge.lock");
const startedAt = new Date().toISOString();

const git = (cwd: string, args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

type Outcome = {
  ok: boolean;
  step: string;
  detail: string;
  from?: string;
  to?: string;
  reverted?: boolean;
};

/** The main folder: the repository this script is in unless --repo names another. */
function mainFolder(): string {
  const start = values.repo ?? dirname(new URL(import.meta.url).pathname);
  return dirname(
    git(start, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
  );
}

function tail(error: unknown): string {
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

/** The checks, in the temporary worktree; the first failure is returned with its output's tail. */
function check(tree: string): string | undefined {
  const steps: [string, string[]][] = [
    ["install", ["install", "--frozen-lockfile", "--prefer-offline"]],
    ["typecheck", ["-r", "typecheck"]],
    ["test", ["-r", "test"]],
    ["build", ["--filter", "@workstation/web", "build"]],
  ];
  for (const [name, args] of steps) {
    try {
      execFileSync("pnpm", args, {
        cwd: tree,
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 30 * 60 * 1000,
        maxBuffer: 64 * 1024 * 1024,
      });
    } catch (error) {
      return `${name} failed:\n${tail(error)}`;
    }
  }
  return undefined;
}

type Running = {
  pid: number;
  url: string;
  watched: boolean;
  command: string[];
  cwd: string;
  env: Record<string, string>;
};

/** The Core running on this home, as /proc describes it, so it can be started again the same way. */
function runningCore(): Running | undefined {
  try {
    const { pid, url } = JSON.parse(
      readFileSync(join(home, "core.json"), "utf8"),
    ) as { pid: number; url: string };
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
      // `node --watch` restarts its child itself when files change.
      watched: env.WATCH_REPORT_DEPENDENCIES !== undefined,
      command,
      cwd: readlinkSync(`/proc/${pid}/cwd`),
      env,
    };
  } catch {
    return undefined;
  }
}

/** Restarts Core: has `node --watch` do it, or stops it gracefully and starts the same command again. */
async function restart(core: Running): Promise<void> {
  if (core.watched) {
    // Touching the entry file is a change the watcher sees: it sends SIGTERM, Core finishes running turns (90 s at
    // most), and the new code starts.
    const entry = core.command.find((arg) => arg.endsWith("main.ts"));
    if (entry === undefined)
      throw new Error("Core's entry file is not on its command line.");
    const now = new Date();
    utimesSync(resolve(core.cwd, entry), now, now);
    return;
  }
  process.kill(core.pid, "SIGTERM");
  for (let waited = 0; alive(core.pid) && waited < 150_000; waited += 500)
    await sleep(500);
  if (alive(core.pid)) process.kill(core.pid, "SIGKILL");
  mkdirSync(join(home, "logs"), { recursive: true });
  const log = openSync(join(home, "logs", "core-restart.log"), "a", 0o600);
  const [command, ...args] = core.command;
  if (command === undefined) throw new Error("Core's command line is empty.");
  spawn(command, args, {
    cwd: core.cwd,
    env: core.env,
    detached: true,
    stdio: ["ignore", log, log],
  }).unref();
}

/** Whether the Core on this home is a new process, answers HTTP and loads its conversations. */
async function healthy(before: Running): Promise<string | undefined> {
  const deadline = Date.now() + 4 * 60 * 1000;
  let last = "Core did not start.";
  while (Date.now() < deadline) {
    await sleep(2000);
    const now = runningCore();
    if (now === undefined) {
      last = "No Core is running.";
      continue;
    }
    if (now.pid === before.pid) {
      last = "Core has not restarted yet.";
      continue;
    }
    try {
      const client = await connect(home);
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

/** Settles the ledger row, if one was given and Core answers. */
async function settle(outcome: Outcome): Promise<void> {
  if (values.work === undefined) return;
  const core = runningCore();
  if (core === undefined) return;
  try {
    const client = await connect(home);
    await client.request(
      "PATCH",
      `/api/work/${encodeURIComponent(values.work)}`,
      {
        state: outcome.ok ? "done" : "failed",
        result: `${outcome.step}: ${outcome.detail}`.slice(0, 2000),
      },
    );
    await client.close();
  } catch {
    // The report file has it.
  }
}

async function merge(): Promise<Outcome> {
  const top = mainFolder();
  const main = git(top, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (main === DEV_BRANCH || main === "HEAD")
    return {
      ok: false,
      step: "start",
      detail: `The main folder is on ${main}, not a main branch.`,
    };
  const from = git(top, ["rev-parse", "HEAD"]);
  try {
    git(top, ["rev-parse", "--verify", "--quiet", `refs/heads/${DEV_BRANCH}`]);
  } catch {
    return {
      ok: false,
      step: "start",
      detail: `There is no ${DEV_BRANCH} branch to merge.`,
      from,
    };
  }
  const ahead = Number(
    git(top, ["rev-list", "--count", `${main}..${DEV_BRANCH}`]),
  );
  if (ahead === 0)
    return {
      ok: true,
      step: "start",
      detail: `Nothing to merge: ${main} has everything on ${DEV_BRANCH}.`,
      from,
      to: from,
    };

  // 1. Merge in a temporary worktree.
  const tree = mkdtempSync(join(tmpdir(), "workstation-merge-"));
  rmSync(tree, { recursive: true, force: true });
  git(top, ["worktree", "add", "--detach", tree, main]);
  try {
    try {
      git(tree, [
        "merge",
        "--no-edit",
        "-m",
        `Merge ${DEV_BRANCH} into ${main}`,
        DEV_BRANCH,
      ]);
    } catch (error) {
      return {
        ok: false,
        step: "merge",
        detail: `${DEV_BRANCH} conflicts with ${main}:\n${tail(error)}`,
        from,
      };
    }
    const to = git(tree, ["rev-parse", "HEAD"]);

    // 2. The checks.
    const failed = check(tree);
    if (failed !== undefined)
      return { ok: false, step: "checks", detail: failed, from, to };

    // 3. Fast-forward the main folder.
    const core = runningCore();
    try {
      git(top, ["merge", "--ff-only", to]);
    } catch (error) {
      return {
        ok: false,
        step: "fast-forward",
        detail: `${main} could not be fast-forwarded:\n${tail(error)}`,
        from,
        to,
      };
    }

    // 4. Restart and check.
    if (core === undefined)
      return {
        ok: true,
        step: "done",
        detail: `Merged ${ahead} commit${ahead === 1 ? "" : "s"} into ${main}. No Core was running, so none was restarted.`,
        from,
        to,
      };
    await restart(core);
    const problem = await healthy(core);
    if (problem === undefined)
      return {
        ok: true,
        step: "done",
        detail: `Merged ${ahead} commit${ahead === 1 ? "" : "s"} into ${main}; Core restarted and is healthy.`,
        from,
        to,
      };

    // 5. Move back and restart again.
    git(top, ["reset", "--keep", from]);
    const now = runningCore();
    if (now !== undefined) await restart(now);
    const again = await healthy(now ?? core);
    return {
      ok: false,
      step: "health",
      detail: `Core was not healthy after the merge (${problem}). ${main} was moved back to ${from.slice(0, 10)}; ${again === undefined ? "Core is healthy again." : `Core is still not healthy: ${again}`}`,
      from,
      to,
      reverted: true,
    };
  } finally {
    try {
      git(top, ["worktree", "remove", "--force", tree]);
    } catch {
      rmSync(tree, { recursive: true, force: true });
      git(top, ["worktree", "prune"]);
    }
  }
}

mkdirSync(join(home, "core"), { recursive: true });
let outcome: Outcome;
if (existsSync(lockFile) && alive(Number(readFileSync(lockFile, "utf8"))))
  outcome = { ok: false, step: "start", detail: "Another merge is running." };
else {
  writeFileSync(lockFile, String(process.pid), { mode: 0o600 });
  try {
    outcome = await merge();
  } catch (error) {
    outcome = { ok: false, step: "error", detail: tail(error) };
  } finally {
    rmSync(lockFile, { force: true });
  }
}
const line = JSON.stringify({
  startedAt,
  endedAt: new Date().toISOString(),
  ...outcome,
});
appendFileSync(report, `${line}\n`, { mode: 0o600 });
await settle(outcome);
console.log(line);
process.exitCode = outcome.ok ? 0 : 1;
