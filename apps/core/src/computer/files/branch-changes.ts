// What a whole branch changes: everything since it left the branch it came from, with what is not committed yet. Read
// with git, which runs nothing of the repository's own here and writes nothing.
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import type { BranchChanges, BranchFile } from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import { readOpen } from "../../safety/fence/guard.ts";
import { readGit } from "./git-summary.ts";

const MOST_FILES = 500;
const MOST_FILE = 1024 * 1024;
const MOST_DIFF = 2 * 1024 * 1024;
/** Where finished work goes, nearest first, by the names used for it. */
const MAINS = ["main", "master"];
const NEAR = "dev";

const git = (folder: string, args: readonly string[]) =>
  readGit(folder, ["-c", "core.fsmonitor=false", ...args], {
    timeout: 20_000,
    maxBuffer: MOST_DIFF,
  });
const line = (folder: string, args: readonly string[]) =>
  git(folder, args).then(
    (text) => text.trim() || undefined,
    () => undefined,
  );

type Since = {
  top: string;
  branch: string | undefined;
  /** The branch it is compared with; none when there is only what is not committed. */
  against: string | undefined;
  /** The commit they share. */
  commit: string;
  commits: number;
};

/** The branch this one came from: of those that finished work goes to, the one with the fewest commits between. */
async function since(folder: string): Promise<Since> {
  const top = await line(folder, ["rev-parse", "--show-toplevel"]);
  const head = await line(folder, ["rev-parse", "--verify", "HEAD"]);
  if (top === undefined || head === undefined)
    throw new RequestError(404, "There is no repository with a commit here.");
  const branch = await line(top, ["symbolic-ref", "--short", "HEAD"]);
  const remote = await line(top, [
    ...["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
  ]);
  const near = branch !== undefined && MAINS.includes(branch) ? [] : [NEAR];
  const names = [...near, ...MAINS, ...(remote === undefined ? [] : [remote])];
  let best: Since = {
    ...{ top, branch, against: undefined },
    ...{ commit: head, commits: 0 },
  };
  for (const name of names) {
    if (name === branch) continue;
    const commit = await line(top, ["merge-base", name, "HEAD"]);
    if (commit === undefined) continue;
    const commits = Number(
      await line(top, ["rev-list", "--count", `${commit}..HEAD`]),
    );
    if (best.against === undefined || commits < best.commits)
      best = { top, branch, against: name, commit, commits };
  }
  return best;
}

const KINDS: Record<string, BranchFile["kind"]> = { A: "added", D: "removed" };

const untracked = async (top: string): Promise<string[]> =>
  (await git(top, ["ls-files", "--others", "--exclude-standard", "-z"]))
    .split("\0")
    // A name that ends in a slash is another repository inside this one.
    .filter((path) => path !== "" && !path.endsWith("/"));

/** The text of a new file as the lines of a difference, or undefined for one that is not text or too big. */
async function newLines(path: string): Promise<string[] | undefined> {
  const found = await lstat(path).catch(() => undefined);
  if (found?.isFile() !== true || found.size > MOST_FILE) return undefined;
  const text = await readOpen(path);
  if (text.includes("\0")) return undefined;
  return text === "" ? [] : text.replace(/\n$/, "").split("\n");
}

export async function branchChanges(folder: string): Promise<BranchChanges> {
  const { top, branch, against, commit, commits } = await since(folder);
  const diff = (how: string) =>
    git(top, [
      ...["diff", how, "-z", "--no-renames", "--no-ext-diff", "--no-textconv"],
      ...[commit, "--"],
    ]);
  const kinds = (await diff("--name-status")).split("\0");
  const files = new Map<string, BranchFile>();
  for (let at = 0; at + 1 < kinds.length; at += 2) {
    const path = kinds[at + 1] ?? "";
    files.set(path, { path, kind: KINDS[kinds[at] ?? ""] ?? "changed" });
  }
  for (const item of (await diff("--numstat")).split("\0")) {
    const [added = "", removed = "", path = ""] = item.split("\t");
    const file = files.get(path);
    // A binary file has dashes for numbers.
    if (file !== undefined && added !== "-") {
      file.added = Number(added);
      file.removed = Number(removed);
    }
  }
  const fresh = await untracked(top);
  const total = files.size + fresh.length;
  for (const path of fresh.slice(0, Math.max(0, MOST_FILES - files.size))) {
    const lines = await newLines(join(top, path));
    files.set(path, {
      ...{ path, kind: "added" },
      ...(lines && { added: lines.length, removed: 0 }),
    });
  }
  const shown = [...files.values()]
    .sort((a, b) => a.path.localeCompare(b.path))
    .slice(0, MOST_FILES);
  return {
    folder: top,
    ...(branch === undefined ? {} : { branch }),
    ...(against === undefined ? {} : { against }),
    ...{ commits, files: shown, more: total - shown.length },
  };
}

/** One file's lines; without them when it is not text. */
export async function branchDiff(
  folder: string,
  path: string,
): Promise<{ diff?: string }> {
  const { top, commit } = await since(folder);
  if ((await untracked(top)).includes(path)) {
    const lines = await newLines(join(top, path));
    if (lines === undefined) return {};
    return {
      diff: [
        `@@ -0,0 +1,${lines.length} @@`,
        ...lines.map((text) => `+${text}`),
      ].join("\n"),
    };
  }
  const text = await git(top, [
    ...["diff", "--no-renames", "--no-ext-diff", "--no-textconv"],
    ...["--no-color", commit, "--", path],
  ]).catch(() => {
    throw new RequestError(400, "It is too long to show, or not there.");
  });
  if (/^Binary files /m.test(text)) return {};
  const start = text.indexOf("\n@@");
  return { diff: start === -1 ? "" : text.slice(start + 1) };
}
