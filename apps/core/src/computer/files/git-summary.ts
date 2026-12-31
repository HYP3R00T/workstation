// Reads a folder's git state for a project's overview: branch, upstream distance, changed files and recent commits.
// Only read-only git commands run, each with a time limit; a folder that is not a repository gives nothing.
import { execFile } from "node:child_process";
import type {
  BranchWork,
  CurrentBranch,
  RepositorySummary,
} from "@workstation/protocol";
import { fenced } from "../../safety/fence/fence.ts";

/** Reads with git. A path is taken as it is written, not as a pattern. */
export function readGit(
  folder: string,
  args: readonly string[],
  limits = { timeout: 5_000, maxBuffer: 1024 * 1024 },
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      ...fenced("git", ["-C", folder, ...args], { folder }),
      {
        ...limits,
        // No pager, prompt or optional locks: a status read never blocks or writes the index.
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_OPTIONAL_LOCKS: "0",
          GIT_LITERAL_PATHSPECS: "1",
        },
      },
      (error, stdout) => (error === null ? resolve(stdout) : reject(error)),
    );
  });
}

/** What is checked out in a folder. Asked every few seconds, so it never looks at the files: one short command. */
export async function currentBranch(folder: string): Promise<CurrentBranch> {
  const read = (...args: string[]) =>
    readGit(folder, args).then(
      (text) => text.trim(),
      () => "",
    );
  const ref = await read("symbolic-ref", "--quiet", "HEAD");
  if (ref !== "") return { folder, branch: ref.replace(/^refs\/heads\//, "") };
  const commit = await read("rev-parse", "--short", "--verify", "HEAD");
  return commit === "" ? {} : { folder, commit };
}

/** Parses `git status --porcelain=v1 --branch`: its `## branch...upstream [ahead N, behind M]` line and the file lines. */
export function parseStatus(
  text: string,
): Pick<
  RepositorySummary,
  "branch" | "upstream" | "ahead" | "behind" | "changes"
> {
  const lines = text.split("\n").filter((line) => line !== "");
  const head = lines[0]?.startsWith("## ") ? lines[0].slice(3) : "";
  const files = lines.filter((line) => !line.startsWith("## ")).length;
  const [names = "", counts = ""] = head.split(" [");
  const [branch, upstream] = names.split("...");
  const detached = branch === undefined || /^HEAD \(no branch\)$/.test(branch);
  const ahead = Number(/ahead (\d+)/.exec(counts)?.[1] ?? 0);
  const behind = Number(/behind (\d+)/.exec(counts)?.[1] ?? 0);
  return {
    ...(detached || branch === ""
      ? {}
      : { branch: branch.replace(/^No commits yet on /, "") }),
    ...(upstream === undefined ? {} : { upstream }),
    ahead,
    behind,
    changes: files,
  };
}

/** What is not committed in a folder, and how far its branch is from its upstream; empty outside a repository. */
export const branchWork = (folder: string): Promise<BranchWork> =>
  readGit(folder, ["status", "--porcelain=v1", "--branch"]).then(
    parseStatus,
    () => ({}),
  );

const SEPARATOR = "\u001f";

/** The summary of one folder, or undefined when it is not a git repository or git is missing. */
export async function repositorySummary(
  folder: string,
  commits = 5,
): Promise<RepositorySummary | undefined> {
  try {
    const inside = (
      await readGit(folder, ["rev-parse", "--is-inside-work-tree"])
    ).trim();
    if (inside !== "true") return undefined;
  } catch {
    return undefined;
  }
  const status = parseStatus(
    await readGit(folder, ["status", "--porcelain=v1", "--branch"]).catch(
      () => "",
    ),
  );
  const log = await readGit(folder, [
    "log",
    `-${commits}`,
    `--format=%h${SEPARATOR}%s${SEPARATOR}%an${SEPARATOR}%ct`,
  ]).catch(() => "");
  return {
    folder,
    ...status,
    commits: log
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const [hash = "", subject = "", author = "", time = "0"] =
          line.split(SEPARATOR);
        return { hash, subject, author, at: Number(time) * 1000 };
      }),
  };
}
