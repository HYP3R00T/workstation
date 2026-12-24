// A worktree of its own for a worker that starts while another has the dev worktree, or while the owner has the dev
// branch in the project's folder: made from dev's last commit, beside
// it, on the branch `worker/<n>`. When the worker reports, its commits are merged into dev and the worktree goes; one
// that conflicts, or that has work left in it, stays. Nothing here is ever forced, so nothing uncommitted is lost.
// Files that .gitignore names are not in git's way, so those are looked for: only what a command makes again may go.
import { access, rmdir } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  type Checkout,
  DEV_BRANCH,
  type Dev,
  devPath,
  git,
} from "./checkouts.ts";

const PREFIX = "worker/";

/** Whether a checkout is a worker's own, not the dev worktree. */
export const isOwn = (checkout: Checkout): boolean =>
  checkout.branch.startsWith(PREFIX);

const there = (checkout: Checkout) =>
  access(join(checkout.path, ".git")).then(
    () => true,
    () => false,
  );

/** What the worktrees beside the project's folder are named after, and what its workers take turns for. */
export const besides = (dev: Dev): string =>
  dev.owners === true ? devPath(dev.path) : dev.path;

/** The worktree of worker `key`, beside the dev worktree. Made when it is not there, and the same one after. */
export async function ownTree(dev: Dev, key: string): Promise<Checkout> {
  const own = { path: `${besides(dev)}-${key}`, branch: `${PREFIX}${key}` };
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

/** What installs and builds make again. */
const REMADE =
  /(^|\/)(node_modules|dist|build|out|target|coverage|\.build|\.cache|\.next|\.turbo|\.vite|\.venv|venv|__pycache__|[^/]+\.(tsbuildinfo|pyc|log))\/?"?$/;

/** What it made that git was told to leave out, and that would go with the worktree. */
const ignored = async (path: string): Promise<string[]> =>
  (await git(path, ["status", "--porcelain", "--ignored"]))
    .split("\n")
    .filter((line) => line.startsWith("!! "))
    .map((line) => line.slice(3))
    .filter((name) => !REMADE.test(name));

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
  if (
    left !== "0" ||
    (await dirty(own.path)) > 0 ||
    (await ignored(own.path)).length > 0
  )
    return;
  await git(dev.path, ["worktree", "remove", own.path], [own.path]).catch(
    async (error: unknown) => {
      // In the fence git empties the folder but cannot take it away; one with anything left in it stays.
      await rmdir(own.path).catch(() => {
        throw error;
      });
      await git(dev.path, ["worktree", "prune"]);
    },
  );
  await git(dev.path, ["branch", "-d", own.branch]);
}

/** The files in which two branches conflict, found without touching any folder. */
async function conflicts(
  path: string,
  ours: string,
  theirs: string,
): Promise<string[]> {
  try {
    await git(path, ["merge-tree", "--write-tree", ours, theirs]);
    return [];
  } catch (error) {
    const { code, stdout } = error as { code?: number; stdout?: string };
    // 1 is its answer for a conflict; anything else went wrong.
    if (code !== 1 || stdout === undefined) throw error;
    // The tree, then a line for each side of each file, then what happened.
    const [files = ""] = stdout.split("\n\n");
    return [
      ...new Set(
        files
          .split("\n")
          .slice(1)
          .map((line) => line.slice(line.indexOf("\t") + 1)),
      ),
    ];
  }
}

/** What git said, without the command it was. */
const why = (error: unknown): string =>
  String((error as { stderr?: string }).stderr ?? error)
    .replace(/^(hint|Aborting).*$/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);

/**
 * Merges what a worker committed into dev, and says how it went, for the report its parent reads. Call it while holding
 * the turn for dev's folder. What is uncommitted there stays: git refuses a merge that would touch it.
 */
export async function bringIn(dev: Checkout, own: Checkout): Promise<string> {
  const stays = `Its work stays on the branch ${own.branch}, in ${own.path}`;
  const commits = await git(dev.path, [
    "rev-list",
    "--count",
    `${DEV_BRANCH}..${own.branch}`,
  ]);
  if (commits !== "0") {
    const files = await conflicts(dev.path, DEV_BRANCH, own.branch);
    if (files.length > 0)
      return `Not merged: it conflicts with ${DEV_BRANCH} in ${files.join(", ")}. ${stays}. Message this worker to merge ${DEV_BRANCH} into its branch and settle them; its next report is merged again.`;
    const head = await git(dev.path, ["rev-parse", own.branch]);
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
      // Only this merge: the owner may have one of their own there, half done.
      const open = await git(dev.path, ["rev-parse", "MERGE_HEAD"]).catch(
        () => "",
      );
      if (open === head)
        await git(dev.path, ["merge", "--abort"]).catch(() => undefined);
      return `Not merged into ${DEV_BRANCH}: ${why(error)}. ${stays}.`;
    }
  }
  const left = await dirty(own.path);
  const kept = await ignored(own.path);
  await closeTree(dev, own).catch(() => undefined);
  const what =
    commits === "0"
      ? "It committed nothing."
      : `Its ${commits} commit${commits === "1" ? " is" : "s are"} merged into ${DEV_BRANCH}, in ${dev.path}.`;
  const also =
    kept.length === 0
      ? ""
      : ` Files that .gitignore names stay in ${own.path}: ${kept.slice(0, 5).join(", ")}${kept.length > 5 ? ` and ${kept.length - 5} more` : ""}.`;
  return `${what}${left === 0 ? "" : ` It left ${left} uncommitted change${left === 1 ? "" : "s"} in ${own.path} (${basename(own.branch)}).`}${also}`;
}
