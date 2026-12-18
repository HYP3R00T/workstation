// Git for Home and the composer: the owner's commits per day across every project, a project's branches, switching
// one, and their open pull requests and issues through their own `gh`. Reads run with time limits; the one write is a
// branch switch the owner asks for, refused while the folder has uncommitted changes.
import { execFile } from "node:child_process";
import type {
  GitActivity,
  GitBranch,
  GitHubItem,
  GitHubItems,
  ProjectBranches,
  ProjectGitHub,
  ProjectGitHubItem,
} from "@workstation/protocol";
import { parseStatus } from "./git-summary.ts";

function run(
  command: string,
  args: readonly string[],
  timeout = 5_000,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        timeout,
        maxBuffer: 8 * 1024 * 1024,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_OPTIONAL_LOCKS: "0",
          GH_PROMPT_DISABLED: "1",
          NO_COLOR: "1",
        },
      },
      (error, stdout, stderr) =>
        error === null
          ? resolve(stdout)
          : reject(Object.assign(error, { stderr: String(stderr) })),
    );
  });
}

const git = (folder: string, args: readonly string[], timeout?: number) =>
  run("git", ["-C", folder, ...args], timeout);

/** YYYY-MM-DD in local time. */
export function dayOf(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The repository's top folder, or undefined when `folder` is not in one. */
async function topOf(folder: string): Promise<string | undefined> {
  try {
    return (await git(folder, ["rev-parse", "--show-toplevel"])).trim();
  } catch {
    return undefined;
  }
}

/**
 * Parses `git log --format=@%H %ct --shortstat`: one `@hash time` line per commit, then its optional shortstat line.
 */
export function parseLog(
  text: string,
): { hash: string; at: number; additions: number; deletions: number }[] {
  const commits: {
    hash: string;
    at: number;
    additions: number;
    deletions: number;
  }[] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("@")) {
      const [hash = "", time = "0"] = line.slice(1).split(" ");
      commits.push({
        hash,
        at: Number(time) * 1000,
        additions: 0,
        deletions: 0,
      });
      continue;
    }
    const last = commits.at(-1);
    if (last === undefined || !line.includes("changed")) continue;
    last.additions += Number(/(\d+) insertion/.exec(line)?.[1] ?? 0);
    last.deletions += Number(/(\d+) deletion/.exec(line)?.[1] ?? 0);
  }
  return commits;
}

/** The owner's commits over the last `count` days, today last, across the repositories that hold `folders`. */
export async function gitActivity(
  folders: readonly string[],
  count: number,
  now = Date.now(),
): Promise<GitActivity> {
  const tops = [
    ...new Set(
      (await Promise.all(folders.map(topOf))).filter(
        (top): top is string => top !== undefined,
      ),
    ),
  ];
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (count - 1));
  const seen = new Map<
    string,
    { at: number; additions: number; deletions: number }
  >();
  await Promise.all(
    tops.map(async (top) => {
      const email = (
        await git(top, ["config", "user.email"]).catch(() => "")
      ).trim();
      if (email === "") return;
      const text = await git(
        top,
        [
          "log",
          "--all",
          "--no-merges",
          `--since=${Math.floor(start.getTime() / 1000)}`,
          `--author=${email}`,
          "--format=@%H %ct",
          "--shortstat",
        ],
        10_000,
      ).catch(() => "");
      for (const commit of parseLog(text)) seen.set(commit.hash, commit);
    }),
  );
  const days = Array.from({ length: count }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return { date: dayOf(day.getTime()), commits: 0 };
  });
  const byDate = new Map(days.map((day) => [day.date, day]));
  let additions = 0;
  let deletions = 0;
  for (const commit of seen.values()) {
    const day = byDate.get(dayOf(commit.at));
    if (day === undefined) continue;
    day.commits += 1;
    additions += commit.additions;
    deletions += commit.deletions;
  }
  return {
    days,
    commits: days.reduce((sum, day) => sum + day.commits, 0),
    additions,
    deletions,
    repositories: tops.length,
  };
}

const TAB = "\t";

/** Parses `git for-each-ref --format=%(refname:short)<TAB>%(committerdate:unix)`, newest first, HEAD aliases dropped. */
export function parseRefs(text: string): GitBranch[] {
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [name = "", time = "0"] = line.split(TAB);
      return { name, at: Number(time) * 1000 };
    })
    .filter((ref) => ref.name !== "" && !/(^|\/)HEAD$/.test(ref.name))
    .sort((a, b) => b.at - a.at);
}

/** The branches of the first of `folders` that is in a git repository, or undefined when none is. */
export async function projectBranches(
  folders: readonly string[],
): Promise<ProjectBranches | undefined> {
  for (const folder of folders) {
    const top = await topOf(folder);
    if (top === undefined) continue;
    const format = `--format=%(refname:short)${TAB}%(committerdate:unix)`;
    const [status, local, remote] = await Promise.all([
      git(top, ["status", "--porcelain=v1", "--branch"]).catch(() => ""),
      git(top, ["for-each-ref", format, "refs/heads"]).catch(() => ""),
      git(top, ["for-each-ref", format, "refs/remotes"]).catch(() => ""),
    ]);
    const state = parseStatus(status);
    return {
      folder: top,
      ...(state.branch === undefined ? {} : { current: state.branch }),
      changes: state.changes,
      local: parseRefs(local),
      remote: parseRefs(remote).filter((ref) => ref.name.includes("/")),
    };
  }
  return undefined;
}

/**
 * Checks out `name` in the project's repository: a local branch, or a remote one as a new local branch that tracks it.
 * Returns the problem in words when it cannot.
 */
export async function switchBranch(
  folders: readonly string[],
  name: string,
): Promise<string | undefined> {
  const branches = await projectBranches(folders);
  if (branches === undefined) return "This project's folder is not in git.";
  if (branches.changes > 0)
    return `The folder has ${branches.changes} uncommitted ${branches.changes === 1 ? "change" : "changes"}. Commit or stash ${branches.changes === 1 ? "it" : "them"} first.`;
  const local = branches.local.some((branch) => branch.name === name);
  const remote = branches.remote.some((branch) => branch.name === name);
  if (!local && !remote) return `There is no branch called ${name}.`;
  const short = name.replace(/^[^/]+\//, "");
  const args = local
    ? ["switch", name]
    : branches.local.some((branch) => branch.name === short)
      ? ["switch", short]
      : ["switch", "--track", name];
  try {
    await git(branches.folder, args, 30_000);
    return undefined;
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim() ?? "";
    return stderr === "" ? "git could not switch the branch." : stderr;
  }
}

type Cached = { at: number; value: GitHubItems };
const cache = new Map<string, Cached>();

/** Parses `gh search … --json number,title,repository,url,updatedAt[,isDraft]`. */
export function parseSearch(text: string): GitHubItem[] {
  const list = JSON.parse(text) as {
    number: number;
    title: string;
    repository?: { nameWithOwner?: string };
    url: string;
    updatedAt: string;
    isDraft?: boolean;
  }[];
  return list.map((item) => ({
    number: item.number,
    title: item.title,
    repository: item.repository?.nameWithOwner ?? "",
    url: item.url,
    updatedAt: Date.parse(item.updatedAt) || 0,
    ...(item.isDraft === undefined ? {} : { draft: item.isDraft }),
  }));
}

/** Open pull requests the owner wrote, or open issues assigned to them, through `gh`; cached for a minute. */
export async function githubItems(
  kind: "pulls" | "issues",
  now = Date.now(),
): Promise<GitHubItems> {
  const hit = cache.get(kind);
  if (hit !== undefined && now - hit.at < 60_000) return hit.value;
  const args =
    kind === "pulls"
      ? [
          "search",
          "prs",
          "--author=@me",
          "--state=open",
          "--sort=updated",
          "--limit=8",
          "--json=number,title,repository,url,updatedAt,isDraft",
        ]
      : [
          "search",
          "issues",
          "--assignee=@me",
          "--state=open",
          "--sort=updated",
          "--limit=8",
          "--json=number,title,repository,url,updatedAt",
        ];
  let value: GitHubItems;
  try {
    value = { items: parseSearch(await run("gh", args, 15_000)) };
  } catch (error) {
    const code = (error as { code?: string }).code;
    const stderr = (error as { stderr?: string }).stderr ?? "";
    value = {
      items: [],
      problem:
        code === "ENOENT"
          ? "GitHub CLI (gh) is not installed."
          : /auth login|not logged/i.test(stderr)
            ? "Sign in with gh auth login to see these."
            : "GitHub could not be reached.",
    };
  }
  cache.set(kind, { at: now, value });
  return value;
}

type CheckNode = { status?: string; conclusion?: string; state?: string };

/** A pull request's checks summed up: any failure fails, anything unfinished is pending. */
export function checksOf(
  rollup: readonly CheckNode[] | undefined,
): ProjectGitHubItem["checks"] {
  if (rollup === undefined || rollup.length === 0) return undefined;
  const failed = new Set([
    "FAILURE",
    "ERROR",
    "TIMED_OUT",
    "CANCELLED",
    "ACTION_REQUIRED",
    "STARTUP_FAILURE",
  ]);
  let pending = false;
  for (const node of rollup) {
    const outcome = (node.conclusion ?? node.state ?? "").toUpperCase();
    if (failed.has(outcome)) return "failing";
    if (
      (node.status !== undefined &&
        node.status.toUpperCase() !== "COMPLETED") ||
      outcome === "PENDING" ||
      outcome === "EXPECTED"
    )
      pending = true;
  }
  return pending ? "pending" : "passing";
}

const reviewOf = (decision: string | undefined): ProjectGitHubItem["review"] =>
  decision === "REVIEW_REQUIRED"
    ? "review"
    : decision === "CHANGES_REQUESTED"
      ? "changes"
      : decision === "APPROVED"
        ? "approved"
        : undefined;

const projectCache = new Map<string, { at: number; value: ProjectGitHub }>();

/**
 * The open pull requests and issues of the repository in `folder`, through the owner's `gh`; cached for a minute.
 * `branches` names the conversation working on each branch, so a pull request links back to it.
 */
export async function projectGitHub(
  folder: string,
  branches: ReadonlyMap<string, number>,
  now = Date.now(),
): Promise<ProjectGitHub> {
  const hit = projectCache.get(folder);
  if (hit !== undefined && now - hit.at < 60_000) return hit.value;
  const gh = (args: readonly string[]) =>
    new Promise<string>((resolve, reject) => {
      execFile(
        "gh",
        args,
        {
          cwd: folder,
          timeout: 15_000,
          maxBuffer: 8 * 1024 * 1024,
          env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
        },
        (error, stdout, stderr) =>
          error === null
            ? resolve(stdout)
            : reject(Object.assign(error, { stderr: String(stderr) })),
      );
    });
  let value: ProjectGitHub;
  try {
    const [repo, pulls, issues] = await Promise.all([
      gh(["repo", "view", "--json", "nameWithOwner"]),
      gh([
        "pr",
        "list",
        "--state=open",
        "--limit=30",
        "--json=number,title,url,updatedAt,isDraft,author,reviewDecision,statusCheckRollup,headRefName",
      ]),
      gh([
        "issue",
        "list",
        "--state=open",
        "--limit=30",
        "--json=number,title,url,updatedAt,author,labels,comments",
      ]),
    ]);
    const items: ProjectGitHubItem[] = [];
    for (const pr of JSON.parse(pulls) as {
      number: number;
      title: string;
      url: string;
      updatedAt: string;
      isDraft?: boolean;
      author?: { login?: string };
      reviewDecision?: string;
      statusCheckRollup?: CheckNode[];
      headRefName?: string;
    }[]) {
      const checks = checksOf(pr.statusCheckRollup);
      const review = reviewOf(pr.reviewDecision);
      const conversationId =
        pr.headRefName === undefined ? undefined : branches.get(pr.headRefName);
      items.push({
        kind: "pull",
        number: pr.number,
        title: pr.title,
        url: pr.url,
        updatedAt: Date.parse(pr.updatedAt) || 0,
        ...(pr.author?.login === undefined ? {} : { author: pr.author.login }),
        ...(pr.isDraft === true ? { draft: true } : {}),
        ...(checks === undefined ? {} : { checks }),
        ...(review === undefined ? {} : { review }),
        ...(conversationId === undefined ? {} : { conversationId }),
      });
    }
    for (const issue of JSON.parse(issues) as {
      number: number;
      title: string;
      url: string;
      updatedAt: string;
      author?: { login?: string };
      labels?: { name: string }[];
      comments?: unknown[];
    }[])
      items.push({
        kind: "issue",
        number: issue.number,
        title: issue.title,
        url: issue.url,
        updatedAt: Date.parse(issue.updatedAt) || 0,
        ...(issue.author?.login === undefined
          ? {}
          : { author: issue.author.login }),
        labels: (issue.labels ?? []).map((label) => label.name),
        comments: issue.comments?.length ?? 0,
      });
    value = {
      repository: (JSON.parse(repo) as { nameWithOwner?: string })
        .nameWithOwner,
      items,
    };
  } catch (error) {
    const code = (error as { code?: string }).code;
    const stderr = (error as { stderr?: string }).stderr ?? "";
    value = {
      items: [],
      problem:
        code === "ENOENT"
          ? "GitHub CLI (gh) is not installed."
          : /auth login|not logged/i.test(stderr)
            ? "Sign in with gh auth login to see these."
            : /no git remote|not a git repository|none of the git remotes/i.test(
                  stderr,
                )
              ? "This project's folder is not a GitHub repository."
              : "GitHub could not be reached.",
    };
  }
  projectCache.set(folder, { at: now, value });
  return value;
}
