// The dev worktree: one persistent git worktree beside a project's repository, on its own branch (`dev`), where
// agents make every change. The owner's tree stays as it is. Workers in the same project take turns in it
// (folder-lock.ts), unless the project gives those that would wait a worktree each (worker-trees.ts), and it is synced from the main tree's branch before new work when it has
// nothing uncommitted. Where `dev` is checked out in the owner's folder itself, that is where changes come together, and
// every worker gets a worktree of its own. A change reaches the main tree only by a merge (cli/merge-dev.ts). The design note is
// docs/develop/athena-and-projects.md.

import { execFile } from "node:child_process";
import { access, mkdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { fenced, fenceState } from "../../safety/fence/fence.ts";

const run = promisify(execFile);

export type Checkout = {
  path: string;
  branch: string;
  /** What was brought to it and run there (prepare.ts), in words for who works there. */
  ready?: string | undefined;
};

/** Where the dev branch is checked out. `owners`: in the project's own folder, where the owner works too. */
export type Dev = Checkout & { owners?: true };

/** The dev worktree's branch, the same in every repository. */
export const DEV_BRANCH = "dev";

export async function git(
  cwd: string,
  args: readonly string[],
  /** Folders this command makes or removes: in the fence only what is there can be opened to it. */
  write: readonly string[] = [],
): Promise<string> {
  if (fenceState().on)
    for (const path of write) await mkdir(path, { recursive: true });
  const { stdout } = await run(
    ...fenced("git", ["-C", cwd, ...args], { folder: cwd, write }),
    {
      timeout: 120_000,
      // A list of the files in a large folder is longer than the usual limit.
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  return stdout.trim();
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/** The main working tree of the repository `folder` is in, or undefined outside git or before the first commit. */
export async function mainTree(folder: string): Promise<string | undefined> {
  try {
    const common = await git(folder, [
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]);
    const top = basename(common) === ".git" ? dirname(common) : undefined;
    if (top === undefined) return undefined;
    await git(top, ["rev-parse", "--verify", "HEAD"]);
    return top;
  } catch {
    return undefined;
  }
}

/** Where the dev worktree of the repository whose main tree is `top` lives: beside it, `<name>-dev`. */
export function devPath(top: string): string {
  return join(dirname(top), `${basename(top)}-dev`);
}

/**
 * The dev worktree of the repository `folder` is in, only when it is already there: this never makes one. With the dev
 * branch in the main tree there is none: a folder left from before then is not where work goes.
 */
export async function existingDevWorktree(
  folder: string,
): Promise<Checkout | undefined> {
  const top = await mainTree(folder);
  if (top === undefined || (await checkedOut(top, DEV_BRANCH)) === top)
    return undefined;
  const path = devPath(top);
  return (await exists(join(path, ".git")))
    ? { path, branch: DEV_BRANCH }
    : undefined;
}

/** The folder a branch is checked out in, if it is. */
async function checkedOut(
  top: string,
  branch: string,
): Promise<string | undefined> {
  const list = await git(top, ["worktree", "list", "--porcelain"]);
  const item = list
    .split("\n\n")
    .find((one) => one.split("\n").includes(`branch refs/heads/${branch}`));
  return /^worktree (.+)$/m.exec(item ?? "")?.[1];
}

/**
 * The dev worktree of the repository `folder` is in: made from the main tree's current commit the first time, the same
 * one after; or the main tree, when the owner has the dev branch there. Undefined when `folder` is not in a git
 * repository with a commit.
 */
export async function devWorktree(folder: string): Promise<Dev | undefined> {
  const top = await mainTree(folder);
  if (top === undefined) return undefined;
  const path = devPath(top);
  const checkout = { path, branch: DEV_BRANCH };
  if ((await checkedOut(top, DEV_BRANCH)) === top)
    return { path: top, branch: DEV_BRANCH, owners: true };
  if (await exists(join(path, ".git"))) return checkout;
  try {
    const branchExists = await git(top, [
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/heads/${DEV_BRANCH}`,
    ]).then(
      () => true,
      () => false,
    );
    // A worktree whose folder was deleted by hand is pruned first, so its branch can be checked out again.
    await git(top, ["worktree", "prune"]);
    await git(
      top,
      branchExists
        ? ["worktree", "add", path, DEV_BRANCH]
        : ["worktree", "add", "-b", DEV_BRANCH, path, "HEAD"],
      [path],
    );
    return checkout;
  } catch {
    return undefined;
  }
}

type DevState = {
  path: string;
  branch: string;
  /** The main tree's branch, which it syncs from and merges into. */
  main: string;
  /** Commits on the dev branch the main branch lacks, and the other way round. */
  ahead: number;
  behind: number;
  /** Files changed and not committed in the dev worktree. */
  uncommitted: number;
};

/** Where the dev worktree stands against the main tree's branch. */
export async function devState(
  checkout: Checkout,
): Promise<DevState | undefined> {
  const top = await mainTree(checkout.path);
  if (top === undefined) return undefined;
  const main = await git(top, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const counts = await git(checkout.path, [
    "rev-list",
    "--left-right",
    "--count",
    `${checkout.branch}...${main}`,
  ]);
  const [ahead, behind] = counts.split(/\s+/).map(Number);
  const status = await git(checkout.path, ["status", "--porcelain"]);
  return {
    ...checkout,
    main,
    ahead: ahead ?? 0,
    behind: behind ?? 0,
    uncommitted: status === "" ? 0 : status.split("\n").length,
  };
}

/**
 * Brings the main branch's new commits into the dev worktree, when it has nothing uncommitted: a merge, so work on the
 * dev branch stays. A conflict is undone and reported. Returns what happened, in a sentence.
 */
export async function syncDev(checkout: Checkout): Promise<string> {
  const state = await devState(checkout);
  if (state === undefined) return "The dev worktree is not in git.";
  if (state.behind === 0) return `Up to date with ${state.main}.`;
  if (state.uncommitted > 0)
    return `Not synced: ${state.uncommitted} uncommitted change${state.uncommitted === 1 ? "" : "s"} in the dev worktree.`;
  try {
    await git(checkout.path, [
      "-c",
      "user.name=Workstation",
      "-c",
      "user.email=workstation@localhost",
      "merge",
      "--no-edit",
      state.main,
    ]);
    return `Synced ${state.behind} commit${state.behind === 1 ? "" : "s"} from ${state.main}.`;
  } catch (error) {
    await git(checkout.path, ["merge", "--abort"]).catch(() => undefined);
    return `Not synced: merging ${state.main} conflicts (${error instanceof Error ? error.message.split("\n")[0] : "unknown"}). Resolve it in the dev worktree.`;
  }
}

/** What an agent working in the dev worktree is told, after its other instructions. */
export function checkoutNote(checkout: Checkout): string {
  if (checkout.branch !== DEV_BRANCH)
    return [
      `You work in a git worktree of your own at ${checkout.path}, on the branch ${checkout.branch}, made from ${DEV_BRANCH}. Make every change there: other agents work in the project's other worktrees at the same time, and the owner in its folder.`,
      ...(checkout.ready === undefined
        ? [
            "It has only what git tracks, so install what you need before running checks.",
          ]
        : ["Besides what git tracks it has this:", checkout.ready]),
      `Commit your changes on ${checkout.branch} before you finish and leave nothing uncommitted. When you report, Core merges the branch into ${DEV_BRANCH}; do not merge it there yourself. Asked to settle a conflict, merge ${DEV_BRANCH} into your branch, resolve it and commit.`,
    ].join(" ");
  return [
    `You work in the project's dev worktree at ${checkout.path}, on the branch ${checkout.branch}. Make every change there, never in the project's own folder, which the owner and the running app use. Other agents take turns in it after you.`,
    ...(checkout.ready === undefined
      ? [
          "It has only what git tracks: uncommitted changes in the project's folder are not in it, and neither are installed dependencies or build output, so install what you need before running checks.",
        ]
      : [
          "Uncommitted changes in the project's folder are not in it. Besides what git tracks it has this:",
          checkout.ready,
        ]),
    `Commit your changes on ${checkout.branch} before you finish, leave nothing uncommitted, and name the branch under Changed. The owner merges it into the main branch when they choose.`,
  ].join(" ");
}
