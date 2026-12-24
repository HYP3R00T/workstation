// The finished work in a repository that a running version does not have yet.
import { git } from "./checkouts.ts";

export type Finished = {
  commit: string;
  /** The branch it was found on, or what was asked for. */
  branch: string;
  /** What it brings, newest first. */
  subjects: string[];
  /** What it newly lets agents, studios or programs do, in the plain words of its commits (`Allows:`). */
  allows: string[];
  /** Commits that change what holds them and do not say what that allows. */
  silent: string[];
  /** Whether it has all of the running version and more. */
  newer: boolean;
  /** How many changes of the running version it does not have. */
  lacks: number;
};

/** What decides what agents, studios and programs may do. A commit that changes it says what that allows. */
export const HOLDS = [
  "apps/core/src/fence",
  "apps/core/src/conversation/host/places.ts",
  "apps/core/src/auth",
  "apps/core/src/http/owner-only.ts",
  "apps/core/src/http/preview-site.ts",
  "apps/core/src/studios/asks.ts",
  "apps/core/src/builtins/agree.ts",
  "apps/core/src/builtins/change",
  "apps/core/src/builtins/admin/project-folder.ts",
];

/** What stands above `allows` and `silent` wherever the owner is asked: on an update's card and before a trial. */
export const ALLOWS = "What it newly allows:";
export const SILENT =
  "These change what agents and studios may do, and do not say how. Ask before you say yes:";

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

/**
 * What a commit message says it newly allows, one line for each. Git's own trailers are the last paragraph alone: a blank
 * line before another trailer would hide it.
 */
const allowsOf = (body: string): string =>
  [...body.matchAll(/^Allows:[ \t]*(.*(?:\n[ \t]+\S.*)*)/gim)]
    .map(([, said = ""]) => said.replace(/\s+/g, " ").trim())
    .join("\n");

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
  const range = async (which: string[], paths: string[] = []) =>
    (
      await git(repo, [
        ...["log", "--format=%s%x1f%B%x1e"],
        ...[...which, "--", ...paths],
      ])
    )
      .split("\x1e")
      .flatMap((one) => {
        const [subject = "", body = ""] = one.trim().split("\x1f");
        return subject === "" ? [] : [{ subject, allows: allowsOf(body) }];
      });
  let which = [`${now}..${commit}`];
  const log =
    now === undefined
      ? []
      : await range(which).catch(() => {
          which = ["-1", commit];
          return range(which);
        });
  const holding = now === undefined ? [] : await range(which, HOLDS);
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
  const lacks =
    now === undefined || newer
      ? 0
      : await git(repo, ["rev-list", "--count", `${commit}..${now}`]).then(
          Number,
          () => 0,
        );
  return {
    ...{ commit, branch, newer, lacks },
    subjects: log.map(({ subject }) => subject),
    allows: log
      .flatMap(({ allows }) => allows.split("\n"))
      .filter((line) => line !== "" && !/^nothing\b/i.test(line)),
    silent: holding
      .filter(({ allows }) => allows === "")
      .map(({ subject }) => subject),
  };
}

/** What to say when a branch brings no update: that is also so after the owner kept a version that is not in it yet. */
export function noUpdate({ branch, lacks, subjects }: Finished): string {
  if (lacks === 0) return "Already up to date.";
  const changes = (count: number) =>
    `${count} ${count === 1 ? "change" : "changes"}`;
  return subjects.length === 0
    ? `Already up to date. ${branch} does not have ${changes(lacks)} running here yet.`
    : `${branch} has ${changes(subjects.length)} for you, but not ${changes(lacks)} running here. To move anyway: workstation update ${branch}`;
}
