// The worktrees and branches of a repository, and switching a folder to another branch as the owner does with `git
// switch`. Nothing here forces, stashes or throws away: when git would have to, it stays where it is and says why.
import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";
import { basename } from "node:path";
import type { ListedBranch } from "@workstation/protocol";
import { fenced } from "../../safety/fence/fence.ts";
import { within } from "../../safety/fence/guard.ts";

/** Why a branch was not switched, in words for the owner. */
export class NotSwitched extends Error {}

function git(
  folder: string,
  args: readonly string[],
  timeout = 10_000,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      ...fenced("git", ["-C", folder, ...args], { folder }),
      {
        timeout,
        maxBuffer: 16 * 1024 * 1024,
        // Its words are read below, so they are the English ones.
        env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" },
      },
      (error, stdout, stderr) =>
        error === null
          ? resolve(stdout)
          : reject(Object.assign(error, { stderr: String(stderr) })),
    );
  });
}

type Worktree = {
  path: string;
  branch?: string;
  /** Shortened, where no branch is checked out. */
  commit?: string;
};

/** Parses `git worktree list --porcelain`. One without files, or whose folder is gone, is left out. */
export function parseWorktrees(text: string): Worktree[] {
  return text.split("\n\n").flatMap((item) => {
    const lines = item.split("\n");
    const said = (name: string) =>
      lines.find((line) => line.startsWith(`${name} `))?.slice(name.length + 1);
    const path = said("worktree");
    if (
      path === undefined ||
      lines.some((line) => /^(bare|prunable)\b/.test(line))
    )
      return [];
    const branch = said("branch")?.replace(/^refs\/heads\//, "");
    const commit = said("HEAD")?.slice(0, 7);
    return branch !== undefined
      ? [{ path, branch }]
      : commit !== undefined
        ? [{ path, commit }]
        : [{ path }];
  });
}

const LOCAL = "refs/heads/";
const REMOTE = "refs/remotes/";
const TAB = "\t";

/**
 * Parses `git for-each-ref --format=<ref> TAB <time> TAB <symref>`, newest first, into local branches and those of
 * remotes that have no local copy. A name that begins with a dash would be an option to git: no branch has one, but a
 * ref can be made with it.
 */
export function parseBranches(
  text: string,
  remotes: readonly string[],
): { local: ListedBranch[]; remote: ListedBranch[] } {
  const local: ListedBranch[] = [];
  const remote: ListedBranch[] = [];
  for (const line of text.split("\n")) {
    const [ref = "", time = "0", symref = ""] = line.split(TAB);
    const at = Number(time) * 1000;
    if (symref !== "") continue;
    if (ref.startsWith(LOCAL))
      local.push({ ref, name: ref.slice(LOCAL.length), at });
    if (ref.startsWith(REMOTE))
      remote.push({ ref, name: ref.slice(REMOTE.length), at });
  }
  const names = new Set(local.map(({ name }) => name));
  const newest = (list: ListedBranch[]) =>
    list
      .filter(({ name }) => !name.startsWith("-"))
      .sort((a, b) => b.at - a.at);
  return {
    local: newest(local),
    remote: newest(remote).filter(({ name }) => {
      const own = withoutRemote(name, remotes);
      return own !== undefined && !own.startsWith("-") && !names.has(own);
    }),
  };
}

/** The branch's name in its own repository: a remote's name may have slashes too. */
function withoutRemote(
  name: string,
  remotes: readonly string[],
): string | undefined {
  const of = remotes
    .filter((remote) => name.startsWith(`${remote}/`))
    .sort((a, b) => b.length - a.length)[0];
  return of === undefined ? undefined : name.slice(of.length + 1);
}

export type Repository = {
  /** The top of the worktree the folder is in. */
  top: string;
  worktrees: Worktree[];
  local: ListedBranch[];
  remote: ListedBranch[];
  remotes: string[];
};

/** The repository a folder is in, or undefined outside one. */
export async function repositoryIn(
  folder: string,
): Promise<Repository | undefined> {
  const top = await git(folder, ["rev-parse", "--show-toplevel"]).then(
    (text) => text.replace(/\n$/, ""),
    () => undefined,
  );
  if (top === undefined || top === "") return undefined;
  const format = `--format=%(refname)${TAB}%(committerdate:unix)${TAB}%(symref)`;
  const [trees, refs, names] = await Promise.all([
    git(top, ["worktree", "list", "--porcelain"]),
    git(top, ["for-each-ref", format, LOCAL, REMOTE]),
    git(top, ["remote"]),
  ]);
  const worktrees = parseWorktrees(trees);
  const remotes = names.split("\n").filter((name) => name !== "");
  const { local, remote } = parseBranches(refs, remotes);
  return {
    top,
    worktrees,
    local: local.map((branch) => {
      const open = worktrees.find(
        (tree) => tree.branch === branch.name && tree.path !== top,
      );
      return open === undefined ? branch : { ...branch, openIn: open.path };
    }),
    remote,
    remotes,
  };
}

/** The worktree a folder is in: the innermost, as one may lie inside another. */
export async function worktreeOf(
  folder: string,
  worktrees: readonly { path: string }[],
): Promise<string | undefined> {
  const real = await realpath(folder).catch(() => folder);
  return worktrees
    .filter(({ path }) => real === path || within(real, path))
    .sort((a, b) => b.path.length - a.path.length)[0]?.path;
}

/**
 * Checks out the branch behind `ref`, one of the repository's own list; one of a remote as a new local branch that
 * follows it. Throws `NotSwitched` when that cannot be done without losing something.
 */
export async function switchTo(folder: string, ref: string): Promise<void> {
  const repository = await repositoryIn(folder);
  if (repository === undefined)
    throw new NotSwitched("This folder is not in git.");
  const { top, local, remote, remotes } = repository;
  // The work of a project stays in its folder, and this would change files around it.
  if ((await realpath(folder)) !== top)
    throw new NotSwitched(
      `This project is only a part of the repository in ${top}. Switch the branch there.`,
    );
  const branch = [...local, ...remote].find((one) => one.ref === ref);
  if (branch === undefined)
    throw new NotSwitched("This branch is not there any more.");
  if (branch.openIn !== undefined)
    throw new NotSwitched(
      `${branch.name} is open in ${basename(branch.openIn)}, and git keeps a branch in one place at a time.`,
    );
  await keepsCommits(top);
  // Git writes over an ignored file without a word, unless told not to.
  const how = ["switch", "--no-guess", "--no-overwrite-ignore"];
  const own = withoutRemote(branch.name, remotes);
  await git(
    top,
    ref.startsWith(LOCAL)
      ? [...how, branch.name]
      : [...how, "--track", "--create", own ?? branch.name, ref],
    120_000,
  ).catch((error: { stderr?: string }) => {
    throw new NotSwitched(whyNot(error.stderr ?? ""));
  });
}

/** With no branch checked out, commits made there are on none, and would be hard to find after a switch. */
async function keepsCommits(top: string): Promise<void> {
  const onBranch = await git(top, ["symbolic-ref", "--quiet", "HEAD"]).then(
    () => true,
    () => false,
  );
  if (onBranch) return;
  const loose = await git(top, [
    ...["rev-list", "--max-count=1", "HEAD"],
    ...["--not", "--branches", "--remotes", "--tags"],
  ]);
  if (loose.trim() !== "")
    throw new NotSwitched(
      "The newest commits here are on no branch. Make a branch for them first.",
    );
}

/** What git said when it refused, in plain words. */
export function whyNot(said: string): string {
  const files = said
    .split("\n")
    .filter((line) => line.startsWith("\t"))
    .map((line) => line.trim());
  const [first, ...more] = files;
  const named =
    first === undefined
      ? "Files here"
      : more.length === 0
        ? first
        : `${first} and ${more.length} more`;
  if (/untracked working tree files would be/.test(said))
    return `${named} would be overwritten, and git has no copy. Move or commit first.`;
  if (/local changes to the following files would be/.test(said))
    return `${named} would lose changes that are not committed. Commit them first.`;
  const during =
    /cannot switch branch (?:while|in the middle of an?) (\w+)/.exec(said)?.[1];
  if (during !== undefined || /resolve your current index first/.test(said))
    return `Git is in the middle of ${during === undefined ? "a merge" : `something here (${during})`}. Finish that first.`;
  if (/index\.lock/.test(said))
    return "Another git command is at work here. Try again in a moment.";
  const line = said
    .split("\n")
    .find((one) => /^(fatal|error): /.test(one))
    ?.replace(/^\w+: /, "");
  return line === undefined
    ? "Git could not switch the branch."
    : `Git: ${line}`;
}
