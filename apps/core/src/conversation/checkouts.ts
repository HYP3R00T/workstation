// A worker's own git checkout: a worktree of the project's repository on a branch of its own, so two workers never
// change the same files. Made before the worker starts, kept after it ends so its branch can be reviewed or merged.

import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Checkout = { path: string; branch: string };

async function git(cwd: string, args: readonly string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", cwd, ...args], {
    timeout: 60_000,
  });
  return stdout.trim();
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * The checkout for `key` under `root`: made from the repository's current commit the first time, the same one after
 * (a rerun of the same start). Undefined when `folder` is not in a git repository with a commit.
 */
export async function makeCheckout(
  folder: string,
  root: string,
  key: string,
): Promise<Checkout | undefined> {
  const safe = key.replace(/[^A-Za-z0-9._-]/g, "-");
  const branch = `workstation/worker-${safe}`;
  const path = join(root, safe);
  if (await exists(path)) return { path, branch };
  try {
    const top = await git(folder, ["rev-parse", "--show-toplevel"]);
    await git(top, ["rev-parse", "--verify", "HEAD"]);
    const branchExists = await git(top, [
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/heads/${branch}`,
    ]).then(
      () => true,
      () => false,
    );
    await git(
      top,
      branchExists
        ? ["worktree", "add", path, branch]
        : ["worktree", "add", "-b", branch, path, "HEAD"],
    );
    return { path, branch };
  } catch {
    return undefined;
  }
}

/** Removes a checkout's folder when it has nothing uncommitted; its branch stays. A checkout with changes is kept. */
export async function removeCheckout(checkout: Checkout): Promise<boolean> {
  try {
    const common = await git(checkout.path, [
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    ]);
    await git(dirname(common), ["worktree", "remove", checkout.path]);
    return true;
  } catch {
    return false;
  }
}

/** What a worker in its own checkout is told, after its other instructions. */
export function checkoutNote(checkout: Checkout): string {
  return [
    `You work in your own git checkout at ${checkout.path}, on the branch ${checkout.branch}, made from the project's last commit. Make every change there, never in the project's own folder, which other workers and the owner use.`,
    "It has only what git tracks: uncommitted changes in the project's folder are not in it, and neither are installed dependencies or build output, so install what you need there before running checks.",
    `Commit your changes on ${checkout.branch} before you finish, and name the branch under Changed.`,
  ].join(" ");
}
