// A worktree of its own for a worker that starts while another has the dev worktree: made from dev's last commit, beside
// it, on the branch `worker/<n>`. When the worker reports, its commits are merged into dev and the worktree goes; one
// that conflicts, or that has work left in it, stays. Nothing here is ever forced, so nothing uncommitted is lost.
import { access, rmdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { type Checkout, DEV_BRANCH, git } from "./checkouts.ts";

const PREFIX = "worker/";

/** Whether a checkout is a worker's own, not the dev worktree. */
export const isOwn = (checkout: Checkout): boolean =>
  checkout.branch.startsWith(PREFIX);

const there = (checkout: Checkout) =>
  access(join(checkout.path, ".git")).then(
    () => true,
    () => false,
  );

/** The worktree of worker `key`, beside the dev worktree. Made when it is not there, and the same one after. */
export async function ownTree(dev: Checkout, key: string): Promise<Checkout> {
  const own = { path: `${dev.path}-${key}`, branch: `${PREFIX}${key}` };
  await openTree(dev, own);
  return own;
}

/** Puts a worker's worktree back when it went after a merge, from dev as it is now or its own branch if that is left. */
export async function openTree(dev: Checkout, own: Checkout): Promise<void> {
  if (await there(own)) return;
  await git(dev.path, ["worktree", "prune"]);
  const kept = await git(dev.path, [
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/heads/${own.branch}`,
  ]).then(
    () => true,
    () => false,
  );
  await git(
    dev.path,
    kept
      ? ["worktree", "add", own.path, own.branch]
      : ["worktree", "add", "-b", own.branch, own.path, DEV_BRANCH],
    [own.path],
  );
}

const dirty = async (path: string): Promise<number> => {
  const status = await git(path, ["status", "--porcelain"]);
  return status === "" ? 0 : status.split("\n").length;
};

/** Removes a worker's worktree and branch, only when dev has all of it. Git itself refuses otherwise. */
export async function closeTree(dev: Checkout, own: Checkout): Promise<void> {
  if (!(await there(own))) return;
  const left = await git(dev.path, [
    "rev-list",
    "--count",
    `${DEV_BRANCH}..${own.branch}`,
  ]);
  if (left !== "0" || (await dirty(own.path)) > 0) return;
  await git(dev.path, ["worktree", "remove", own.path], [own.path]).catch(
    async (error: unknown) => {
      // In a sandbox git empties the folder but cannot take it away; one with anything left in it stays.
      await rmdir(own.path).catch(() => {
        throw error;
      });
      await git(dev.path, ["worktree", "prune"]);
    },
  );
  await git(dev.path, ["branch", "-d", own.branch]);
}

/**
 * Merges what a worker committed into dev, and says how it went, for the report its parent reads. Call it while holding
 * the dev worktree's turn.
 */
export async function bringIn(dev: Checkout, own: Checkout): Promise<string> {
  const stays = `Its work stays on the branch ${own.branch}, in ${own.path}`;
  if ((await dirty(dev.path)) > 0)
    return `Not merged into ${DEV_BRANCH}: ${dev.path} has uncommitted changes. ${stays}.`;
  const commits = await git(dev.path, [
    "rev-list",
    "--count",
    `${DEV_BRANCH}..${own.branch}`,
  ]);
  if (commits !== "0")
    try {
      await git(dev.path, [
        "-c",
        "user.name=Workstation",
        "-c",
        "user.email=workstation@localhost",
        "merge",
        "--no-edit",
        own.branch,
      ]);
    } catch (error) {
      const files = await git(dev.path, [
        "diff",
        "--name-only",
        "--diff-filter=U",
      ]).catch(() => "");
      await git(dev.path, ["merge", "--abort"]).catch(() => undefined);
      return files === ""
        ? `Not merged into ${DEV_BRANCH}: ${error instanceof Error ? error.message.split("\n")[0] : "git refused"}. ${stays}.`
        : `Not merged: it conflicts with ${DEV_BRANCH} in ${files.split("\n").join(", ")}. ${stays}. Message this worker to merge ${DEV_BRANCH} into its branch and settle them; its next report is merged again.`;
    }
  const left = await dirty(own.path);
  await closeTree(dev, own).catch(() => undefined);
  const what =
    commits === "0"
      ? "It committed nothing."
      : `Its ${commits} commit${commits === "1" ? " is" : "s are"} merged into ${DEV_BRANCH}, in ${dev.path}.`;
  return left === 0
    ? what
    : `${what} It left ${left} uncommitted change${left === 1 ? "" : "s"} in ${own.path} (${basename(own.branch)}).`;
}
