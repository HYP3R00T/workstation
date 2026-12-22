// Merges Workstation's dev branch (dev) into the branch its main folder has checked out, safely, and restarts Core on
// the result. This is tooling for developing Workstation, not part of what a user runs: Athena schedules it with
// admin_merge once the owner says so, the owner's own setup can run it on a timer, and the owner can run it by hand:
//
//   node scripts/merge-dev.ts [--repo <main folder>] [--home <machine folder>] [--work <ledger row>]
//
// Only committed work on dev is merged: uncommitted changes in the dev worktree never are.
//
// 1. Merges dev into the main branch in a temporary worktree, so the main folder is untouched until it passes; a
//    conflict stops here.
// 2. Runs the checks there: install, typecheck, tests, web build. A failure stops here, with the tail of its output.
// 3. Moves Core onto the merge with apps/core/src/lifecycle/swap.ts: a snapshot of the conversation store, a
//    fast-forward, a graceful restart and a health check; if Core is not healthy, the snapshot and the previous commit
//    come back and Core starts again.
//
// Every run appends one JSON line to `<home>/core/merges.jsonl`, prints it, and settles the ledger row given with
// --work. Only one merge runs at a time.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { settleMerge } from "../apps/core/src/conversation/merge-settle.ts";
import {
  alive,
  git,
  type Outcome,
  swapTo,
  tail,
} from "../apps/core/src/lifecycle/swap.ts";
import { resolveHome } from "../apps/core/src/storage/home.ts";

const DEV_BRANCH = "dev";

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

/** The main folder: the repository this script is in unless --repo names another. */
function mainFolder(): string {
  const start = values.repo ?? dirname(new URL(import.meta.url).pathname);
  return dirname(
    git(start, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
  );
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

    // 3. Move Core onto it, with a way back.
    return await swapTo({
      repo: top,
      target: to,
      what: `Merged ${ahead} commit${ahead === 1 ? "" : "s"} into ${main}`,
      home: resolveHome(home),
    });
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
// Record the managed attempt before doing any merge work. A missing terminal record means unknown, not failure.
if (values.work !== undefined)
  appendFileSync(
    report,
    `\n${JSON.stringify({ event: "started", work: values.work, pid: process.pid, startedAt })}\n`,
    { mode: 0o600 },
  );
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
  ...(values.work === undefined ? {} : { work: values.work }),
  endedAt: new Date().toISOString(),
  ...outcome,
});
// A leading newline separates this record from an earlier append interrupted mid-line.
appendFileSync(report, `\n${line}\n`, { mode: 0o600 });
if (
  values.work !== undefined &&
  !(await settleMerge(home, values.work, outcome))
)
  console.error(
    `Could not settle work ${values.work}; the merge outcome is in ${report}.`,
  );
console.log(line);
process.exitCode = outcome.ok ? 0 : 1;
