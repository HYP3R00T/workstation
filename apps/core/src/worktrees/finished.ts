// The finished work in a repository that a running version does not have yet.
import { git } from "./checkouts.ts";

export type Finished = {
  commit: string;
  /** The branch it was found on, or what was asked for. */
  branch: string;
  /** What it brings, newest first. */
  subjects: string[];
  /** Whether it has all of the running version and more. */
  newer: boolean;
};

/** The remote branch that `branch` follows, freshly fetched, when it is ahead of it. */
async function ahead(repo: string, branch: string) {
  try {
    const from = await git(repo, [
      ...["rev-parse", "--abbrev-ref", `${branch}@{upstream}`],
    ]);
    const [remote = "", ...name] = from.split("/");
    await git(repo, ["fetch", "--quiet", remote, name.join("/")]);
    await git(repo, ["merge-base", "--is-ancestor", branch, from]);
    return from;
  } catch {
    return undefined;
  }
}

/** `want`, a branch or a commit, and what it brings to a version made from `now`. */
export async function finished(
  repo: string,
  want: string,
  now: string | undefined,
): Promise<Finished> {
  const branch = (await ahead(repo, want)) ?? want;
  let commit: string;
  try {
    commit = await git(repo, [
      ...["rev-parse", "--verify", "--quiet", "--end-of-options"],
      `${branch}^{commit}`,
    ]);
  } catch {
    throw new Error(`${repo} has no commit ${want}.`);
  }
  // What ran before may not be in the repository any more: then only the commit itself is named.
  const range = (which: string[]) =>
    git(repo, ["log", "--format=%s", ...which]);
  const log =
    now === undefined
      ? ""
      : await range([`${now}..${commit}`]).catch(() => range(["-1", commit]));
  const newer =
    now === undefined ||
    (now !== commit &&
      (await git(repo, ["merge-base", "--is-ancestor", now, commit]).then(
        () => true,
        // One that is not there any more cannot be missed.
        () =>
          git(repo, ["cat-file", "-e", now]).then(
            () => false,
            () => true,
          ),
      )));
  return { commit, branch, subjects: log === "" ? [] : log.split("\n"), newer };
}
