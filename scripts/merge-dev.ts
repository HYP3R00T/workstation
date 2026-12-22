// Merges Workstation's dev branch (dev) into the branch its main folder has checked out, safely, and restarts Core on
// the result. This is tooling for developing Workstation, not part of what a user runs: Athena schedules it with
// admin_merge once the owner says so, the owner's own setup can run it on a timer, and the owner can run it by hand:
//
//   node scripts/merge-dev.ts [--repo <main folder>] [--home <machine folder>] [--work <ledger row>]
//
// Only committed work on dev is merged: uncommitted changes in the dev worktree never are.
//
// 1. Merges dev into the main branch in a temporary worktree, so the main folder is untouched until it passes; a
//    conflict stops here. When the main branch tracks a GitHub remote, the merge starts from the remote's main.
// 2. Runs the checks there: install, typecheck, tests, web build. A failure stops here, with the tail of its output.
// 3. With a remote, main changes only through a pull request: dev is pushed, a pull request from dev into main is
//    opened (or the open one reused), its checks are awaited, and it is merged with a merge commit (gh). Without one,
//    the merge commit made in step 1 is used.
// 4. Moves Core onto the result with apps/core/src/lifecycle/swap.ts: a snapshot of the conversation store, a
//    fast-forward of the main folder (the `git pull` of the merged pull request), a graceful restart and a health check;
//    if Core is not healthy, the snapshot and the previous commit come back and Core starts again.
//
// Every run appends one JSON line to `<home>/core/merges.jsonl` and prints it. Core replays managed outcomes
// to notify and settle the ledger row given with --work. Only one merge runs at a time.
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

type Remote = { name: string; branch: string; ref: string };

/** The remote branch the main branch tracks, if any. */
function upstreamOf(top: string, main: string): Remote | undefined {
  try {
    const name = git(top, ["config", `branch.${main}.remote`]);
    const merge = git(top, ["config", `branch.${main}.merge`]);
    if (name === "" || name === "." || merge === "") return undefined;
    const branch = merge.replace(/^refs\/heads\//, "");
    return { name, branch, ref: `${name}/${branch}` };
  } catch {
    return undefined;
  }
}

/** gh's output, trimmed; it runs in the main folder, so it finds the repository from its remote. */
function gh(top: string, args: string[], timeout = 60_000): string {
  return execFileSync("gh", args, {
    cwd: top,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout,
  }).trim();
}

/**
 * Pushes dev, opens (or reuses) the pull request from dev into main, waits for its checks and merges it with a merge
 * commit, so the main folder can fast-forward to it. Returns the merged commit, fetched.
 */
async function throughPullRequest(
  top: string,
  main: string,
  remote: Remote,
  ahead: number,
): Promise<
  | { ok: true; merged: string; url: string }
  | { ok: false; outcome: Omit<Outcome, "from"> }
> {
  const fail = (step: string, detail: string) =>
    ({ ok: false, outcome: { ok: false, step, detail } }) as const;
  const head = git(top, ["rev-parse", DEV_BRANCH]);
  try {
    // Never forced: a dev on the remote that is not behind ours stops here.
    git(top, [
      "push",
      "--quiet",
      remote.name,
      `${DEV_BRANCH}:refs/heads/${DEV_BRANCH}`,
    ]);
  } catch (error) {
    return fail(
      "push",
      `Could not push ${DEV_BRANCH} to ${remote.name}:\n${tail(error)}`,
    );
  }
  let url: string;
  try {
    url = gh(top, [
      "pr",
      "list",
      "--head",
      DEV_BRANCH,
      "--base",
      remote.branch,
      "--state",
      "open",
      "--json",
      "url",
      "--jq",
      ".[0].url // empty",
    ]);
    if (url === "") {
      const log = git(top, [
        "log",
        "--format=- %s",
        `${remote.ref}..${DEV_BRANCH}`,
      ]);
      url =
        gh(top, [
          "pr",
          "create",
          "--base",
          remote.branch,
          "--head",
          DEV_BRANCH,
          "--title",
          `Merge ${DEV_BRANCH} into ${main} (${ahead} commit${ahead === 1 ? "" : "s"})`,
          "--body",
          `Opened by Workstation's managed merge (scripts/merge-dev.ts) after the checks passed on the merge.\n\n${log}\n`,
        ])
          .split("\n")
          .filter((line) => line.startsWith("https://"))
          .at(-1) ?? "";
      if (url === "") return fail("pull request", "gh opened no pull request.");
    }
  } catch (error) {
    return fail(
      "pull request",
      `Could not open the pull request from ${DEV_BRANCH}:\n${tail(error)}`,
    );
  }
  // The pull request's own checks, when the repository has any.
  try {
    gh(
      top,
      ["pr", "checks", url, "--watch", "--interval", "20"],
      30 * 60 * 1000,
    );
  } catch (error) {
    const text = tail(error);
    if (!/no checks reported/i.test(text))
      return fail(
        "pull request checks",
        `The checks of ${url} did not pass:\n${text}`,
      );
  }
  try {
    gh(top, ["pr", "merge", url, "--merge", "--match-head-commit", head]);
  } catch (error) {
    return fail(
      "pull request merge",
      `Could not merge ${url}:\n${tail(error)}`,
    );
  }
  let merged = "";
  for (let attempt = 0; attempt < 30 && merged === ""; attempt++) {
    try {
      merged = gh(top, [
        "pr",
        "view",
        url,
        "--json",
        "mergeCommit",
        "--jq",
        ".mergeCommit.oid // empty",
      ]);
    } catch {
      merged = "";
    }
    if (merged === "") await new Promise((done) => setTimeout(done, 2000));
  }
  if (merged === "")
    return fail("pull request merge", `${url} did not report a merge commit.`);
  try {
    git(top, ["fetch", "--quiet", remote.name, remote.branch]);
  } catch (error) {
    return fail(
      "fetch",
      `${url} is merged, but ${remote.ref} could not be fetched:\n${tail(error)}`,
    );
  }
  return { ok: true, merged, url };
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
  const remote = upstreamOf(top, main);
  if (remote !== undefined) {
    try {
      git(top, ["fetch", "--quiet", remote.name, remote.branch]);
    } catch (error) {
      return {
        ok: false,
        step: "fetch",
        detail: `Could not fetch ${remote.ref}:\n${tail(error)}`,
        from,
      };
    }
    // The main folder must be able to fast-forward to whatever the pull request makes of the remote's main.
    try {
      git(top, ["merge-base", "--is-ancestor", from, remote.ref]);
    } catch {
      return {
        ok: false,
        step: "start",
        detail: `${main} has commits that are not on ${remote.ref}. Bring them in through a pull request first; nothing was merged.`,
        from,
      };
    }
  }
  const base = remote?.ref ?? main;
  const ahead = Number(
    git(top, ["rev-list", "--count", `${base}..${DEV_BRANCH}`]),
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
  git(top, ["worktree", "add", "--detach", tree, base]);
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

    const what = `Merged ${ahead} commit${ahead === 1 ? "" : "s"} into ${main}`;
    if (remote === undefined)
      // 4. Move Core onto it, with a way back.
      return await swapTo({
        repo: top,
        target: to,
        what,
        home: resolveHome(home),
      });

    // 3. Through a pull request.
    const pulled = await throughPullRequest(top, main, remote, ahead);
    if (!pulled.ok) return { ...pulled.outcome, from };
    // 4. Pull the merged main into the main folder and move Core onto it, with a way back.
    const outcome = await swapTo({
      repo: top,
      target: pulled.merged,
      what: `${what} through pull request ${pulled.url}`,
      home: resolveHome(home),
    });
    if (!outcome.ok && outcome.reverted === true)
      outcome.detail += `\nThe pull request is merged on ${remote.ref}; only this computer went back. Fix forward with a new pull request.`;
    return outcome;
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
console.log(line);
process.exitCode = outcome.ok ? 0 : 1;
