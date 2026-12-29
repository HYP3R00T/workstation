// Merges Workstation's dev branch (dev) into its main branch, safely. This is tooling for developing Workstation, not
// part of what a user runs: Athena starts it with admin_dev once the owner says so, from the installed app, which no agent
// can change. By hand:
//
//   node apps/core/src/cli/merge-dev.ts [--repo <development folder>] [--home <machine folder>] [--work <ledger row>]
//                             [--commit <commit> [--update | --stable]]
//
// Only committed work on dev is merged, with one commit more that gives it its version (install/lifecycle/raise-version.ts), and what the owner runs does not change: `workstation update` does that. With
// --commit nothing is merged unless dev is at that commit, and with --update what the owner runs moves to the merge when
// that holds exactly what the commit does: their yes was to that. --stable says that their yes was to the stable version
// that dev holds. Without it none is merged, since the merge releases it.
//
// 0. With a remote, a merge is a release: dev gets its next version from the notes that none has yet.
// 1. Merges dev into the main branch in a temporary worktree; a conflict stops here. When the main branch tracks a
//    GitHub remote, the merge starts from the remote's main.
// 2. Runs the checks there: install, typecheck, web build. A failure stops here, with the tail of its output. The tests
//    run on GitHub, with the pull request's checks, as the owner's computer is in use; without a remote they run here.
// 3. With a remote, main changes only through a pull request: dev is pushed, a pull request from dev into main is
//    opened (or the open one reused), its checks are awaited, and it is merged with a merge commit (gh). Without one,
//    the merge commit made in step 1 is used.
// 4. Moves the main branch here forward to it, with its folder when it is checked out there.
//
// Every run appends one JSON line to `<home>/core/merges.jsonl` and prints it. Core replays managed outcomes
// to notify and settle the ledger row given with --work. Only one merge runs at a time.
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { resolveHome } from "../base/storage/home.ts";
import { oneAtATime } from "../install/lifecycle/lock.ts";
import {
  checkVersion,
  raiseVersion,
} from "../install/lifecycle/raise-version.ts";
import {
  fenceFor,
  git,
  inFence,
  type Outcome,
  tail,
} from "../install/lifecycle/swap.ts";
import { realSync } from "../safety/fence/guard.ts";
import { holdReach } from "../safety/fence/reach.ts";

const DEV_BRANCH = "dev";
/** What the owner said yes to, with the commit of its version. */
let agreed: string | undefined;

const { values } = parseArgs({
  options: {
    repo: { type: "string" },
    home: { type: "string" },
    work: { type: "string" },
    commit: { type: "string" },
    update: { type: "boolean", default: false },
    stable: { type: "boolean", default: false },
  },
});
const home = resolve(
  values.home ??
    process.env.WORKSTATION_HOME ??
    join(homedir(), ".workstation"),
);
const report = join(home, "core", "merges.jsonl");
const startedAt = new Date().toISOString();

/** The main folder: the repository this script is in unless --repo names another. */
function mainFolder(): string {
  const start = values.repo ?? dirname(new URL(import.meta.url).pathname);
  return dirname(
    git(start, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
  );
}

/**
 * The checks, in the temporary worktree, with their temporary files on the disk: /tmp is small, and shared with whatever
 * else runs. The first failure is returned with its output's tail.
 */
function check(tree: string, tests: boolean): string | undefined {
  // Short, as sockets lie in it.
  const temporary = mkdtempSync(join(dirname(tree), "ws-m-"));
  try {
    return checkWith(tree, tests, { ...process.env, TMPDIR: temporary });
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

/** The names of the tests that failed: the end of the output has only where. */
function failedTests(error: unknown): string[] {
  const { stdout, stderr } = error as { stdout?: unknown; stderr?: unknown };
  const names = `${stdout ?? ""}\n${stderr ?? ""}`.match(/^ *FAIL .*/gm) ?? [];
  return [...new Set(names.map((name) => name.trim()))].slice(0, 10);
}

function checkWith(
  tree: string,
  tests: boolean,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const steps: [string, string[]][] = [
    ["install", ["install", "--frozen-lockfile", "--prefer-offline"]],
    ["typecheck", ["-r", "typecheck"]],
    ...(tests
      ? [["test", ["exec", "vitest", "run"]] satisfies [string, string[]]]
      : []),
    ["build", ["--filter", "@workstation/web", "build"]],
  ];
  for (const [name, args] of steps) {
    try {
      inFence("pnpm", args, { cwd: tree, env, timeout: 30 * 60 * 1000 });
    } catch (error) {
      return [`${name} failed:`, ...failedTests(error), tail(error)].join("\n");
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
  return inFence("gh", args, { cwd: top, timeout });
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** How long GitHub may take to begin the checks of what was pushed. */
const CHECKS_BEGIN_MS = 2 * 60 * 1000;

/**
 * Waits for the pull request's own checks; what is wrong with them, if anything. GitHub begins them some seconds after
 * the push, and until then says that there are none, or shows those of the commit before.
 */
async function pullRequestChecks(
  top: string,
  url: string,
  head: string,
): Promise<string | undefined> {
  const begin = Date.now() + CHECKS_BEGIN_MS;
  const expected = existsSync(join(top, ".github/workflows"));
  for (;;) {
    let none: boolean;
    try {
      const at = gh(top, [
        ...["pr", "view", url, "--json", "headRefOid"],
        ...["--jq", ".headRefOid"],
      ]);
      none = at !== head;
      if (!none)
        gh(
          top,
          ["pr", "checks", url, "--watch", "--interval", "20"],
          30 * 60 * 1000,
        );
    } catch (error) {
      const text = tail(error);
      none = /no checks reported/i.test(text);
      if (!none) return text;
    }
    if (!none) return undefined;
    if (!expected) return undefined;
    if (Date.now() > begin) return "They did not begin.";
    await sleep(5000);
  }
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
          `Opened by Workstation's managed merge (apps/core/src/cli/merge-dev.ts) after the checks passed on the merge.\n\n${log}\n`,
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
  const wrong = await pullRequestChecks(top, url, head);
  if (wrong !== undefined)
    return fail(
      "pull request checks",
      `The checks of ${url} did not pass:\n${wrong}`,
    );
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
    if (merged === "") await sleep(2000);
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

/**
 * Gives dev its next version, in a worktree of its own: others may have unfinished work in its folder. A stable version
 * is there already, and stays exactly what the owner said yes to.
 */
function raiseDev(top: string, here: string, remote: Remote): void {
  const run = (program: string, args: string[], cwd: string) =>
    inFence(program, args, { cwd });
  git(top, ["fetch", "--quiet", "--tags", remote.name]);
  const tree = temporaryTree(top, DEV_BRANCH);
  try {
    if (values.stable) {
      git(tree, ["merge", "--quiet", "--no-edit", remote.ref]);
      if (git(tree, ["diff", "--name-only", DEV_BRANCH, "HEAD"]) !== "")
        throw new Error(
          `${remote.ref} has changes that dev lacks, so the release would not be what the owner said yes to.`,
        );
      checkVersion(tree, run);
      return;
    }
    // First what main has: its version is there too. The merge itself tells of a conflict.
    try {
      git(tree, ["merge", "--quiet", "--no-edit", remote.ref]);
    } catch {
      return;
    }
    // Of all packages, only what makes the version: Changesets.
    run(
      "pnpm",
      [
        ...["install", "--filter", "workstation"],
        ...["--frozen-lockfile", "--prefer-offline"],
      ],
      tree,
    );
    raiseVersion(tree, "dev", run);
    agreed = git(tree, ["rev-parse", "HEAD"]);
    if (here === DEV_BRANCH)
      git(top, ["merge", "--quiet", "--ff-only", agreed]);
    else
      git(top, ["fetch", "--quiet", ".", `${agreed}:refs/heads/${DEV_BRANCH}`]);
  } finally {
    removeTree(top, tree);
  }
}

/**
 * A worktree at a commit. Not in /tmp, which is another folder inside a sandbox: the tests of those make their home folder
 * in the worktree.
 */
function temporaryTree(top: string, at: string): string {
  const caches = join(homedir(), ".cache");
  mkdirSync(caches, { recursive: true });
  const tree = mkdtempSync(join(caches, "workstation-merge-"));
  rmSync(tree, { recursive: true, force: true });
  git(top, ["worktree", "add", "--detach", tree, at]);
  return tree;
}

function removeTree(top: string, tree: string): void {
  try {
    git(top, ["worktree", "remove", "--force", tree]);
  } catch {
    rmSync(tree, { recursive: true, force: true });
    git(top, ["worktree", "prune"]);
  }
}

/** Where main is, or why nothing can be merged from what is here. */
function startOf(top: string, main: string): { from: string } | Outcome {
  let from: string;
  try {
    from = git(top, ["rev-parse", "--verify", "--quiet", `refs/heads/${main}`]);
  } catch {
    return {
      ok: false,
      step: "start",
      detail: `There is no ${main} branch to merge into.`,
    };
  }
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
  const { commit } = values;
  if (commit !== undefined && git(top, ["rev-parse", DEV_BRANCH]) !== commit)
    return {
      ok: false,
      step: "start",
      detail: `${DEV_BRANCH} is not at ${commit.slice(0, 7)} any more, which the owner said yes to. Nothing was merged. Ask again for what is there now.`,
      from,
    };
  return { from };
}

/** Fetches the main branch of the remote. Says why it cannot be merged into, when it cannot. */
function fetchMain(
  top: string,
  main: string,
  from: string,
  remote: Remote,
): Outcome | undefined {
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
  // The main branch must be able to fast-forward to whatever the pull request makes of the remote's main.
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
  return undefined;
}

async function merge(): Promise<Outcome> {
  // The checks run what is on dev, which agents wrote, and git runs the checkout's hooks.
  await fenceFor(resolveHome(home));
  const top = mainFolder();
  // In the fence the repository is there to read only, unless a program says it is to change. Core says so for the
  // projects of its agents; this one runs apart from Core.
  holdReach(() => ({ home: false, folders: [realSync(top)], given: () => [] }));
  const here = git(top, ["rev-parse", "--abbrev-ref", "HEAD"]);
  // The development folder may have dev itself checked out.
  const main = here === DEV_BRANCH || here === "HEAD" ? "main" : here;
  const start = startOf(top, main);
  if ("ok" in start) return start;
  const { from } = start;
  const remote = upstreamOf(top, main);
  const problem = remote && fetchMain(top, main, from, remote);
  if (problem !== undefined) return problem;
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

  if (remote !== undefined)
    try {
      raiseDev(top, here, remote);
    } catch (error) {
      return {
        ok: false,
        step: "version",
        detail: `${DEV_BRANCH} has no version to merge:\n${tail(error) || String(error)}`,
        from,
      };
    }

  // 1. Merge in a temporary worktree.
  const tree = temporaryTree(top, base);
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
    const failed = check(tree, remote === undefined);
    if (failed !== undefined)
      return { ok: false, step: "checks", detail: failed, from, to };

    const what = `Merged ${ahead} commit${ahead === 1 ? "" : "s"} into ${main}`;
    // 3. Through a pull request.
    const pulled =
      remote && (await throughPullRequest(top, main, remote, ahead));
    if (pulled?.ok === false) return { ...pulled.outcome, from };
    const merged = pulled?.merged ?? to;
    // 4. Bring the main branch here forward.
    try {
      if (here === main) git(top, ["merge", "--ff-only", merged]);
      else git(top, ["fetch", "--quiet", ".", `${merged}:refs/heads/${main}`]);
    } catch (error) {
      return {
        ok: false,
        step: "fast-forward",
        detail: `${main} in ${top} could not move to ${merged.slice(0, 10)}${pulled === undefined ? "" : `, though ${pulled.url} is merged`}:\n${tail(error)}`,
        ...{ from, to: merged },
      };
    }
    return {
      ok: true,
      step: "done",
      detail: `${what}${pulled === undefined ? "" : ` through pull request ${pulled.url}`}. What runs did not change.`,
      ...{ from, to: merged },
    };
  } finally {
    removeTree(top, tree);
  }
}

/** Whether `merged` holds exactly what the commit the owner said yes to does, and not something more from main. */
function sameContent(merged: string, agreed: string): boolean {
  try {
    const tree = (commit: string) =>
      git(mainFolder(), ["rev-parse", `${commit}^{tree}`]);
    return tree(merged) === tree(agreed);
  } catch {
    return false;
  }
}

/** The program that moves the app, of the same version as this one. */
const UPDATE = fileURLToPath(new URL("./update.ts", import.meta.url));

mkdirSync(join(home, "core"), { recursive: true });
// Record the managed attempt before doing any merge work. A missing terminal record means unknown, not failure.
if (values.work !== undefined)
  appendFileSync(
    report,
    `\n${JSON.stringify({ event: "started", work: values.work, pid: process.pid, startedAt })}\n`,
    { mode: 0o600 },
  );
const outcome = await oneAtATime<Outcome>(
  join(home, "core", "merge.lock"),
  { ok: false, step: "start", detail: "Another merge is running." },
  merge,
).catch(
  (error): Outcome => ({ ok: false, step: "error", detail: tail(error) }),
);
const wanted = values.update && outcome.ok;
const goesOn =
  wanted &&
  outcome.to !== undefined &&
  values.commit !== undefined &&
  sameContent(outcome.to, agreed ?? values.commit);
if (wanted && !goesOn)
  outcome.detail +=
    " What the owner runs was not updated: main also has changes that were not on the card. Ask for that update by itself.";
const line = JSON.stringify({
  startedAt,
  ...(values.work === undefined ? {} : { work: values.work }),
  endedAt: new Date().toISOString(),
  ...outcome,
  // How it all went is in the journal of updates then.
  ...(goesOn ? { next: "update" } : {}),
});
// A leading newline separates this record from an earlier append interrupted mid-line.
appendFileSync(report, `\n${line}\n`, { mode: 0o600 });
console.log(line);
process.exitCode = outcome.ok ? 0 : 1;
// This program stays until it is done: Core takes a merge whose program is gone for one that was cut off.
if (goesOn)
  process.exitCode =
    spawnSync(
      process.execPath,
      [
        ...[UPDATE, outcome.to ?? "", "--home", home],
        ...(values.work === undefined ? [] : ["--work", values.work]),
      ],
      { stdio: "inherit" },
    ).status ?? 1;
