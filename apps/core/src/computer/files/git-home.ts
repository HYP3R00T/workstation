// Git for Home: the owner's commits per day across every project, and their open pull requests and issues through
// their own `gh`. Only reads, with time limits.
import { execFile } from "node:child_process";
import type {
  GitActivity,
  GitHubItem,
  GitHubItems,
  ProjectGitHub,
  ProjectGitHubItem,
} from "@workstation/protocol";
import { fenced } from "../../safety/fence/fence.ts";

function run(
  command: string,
  args: readonly string[],
  timeout = 5_000,
  folder?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      ...fenced(command, args, { folder }),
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
  run("git", ["-C", folder, ...args], timeout, folder);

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

/** The owner's commits over the last `count` days, today last, across the repositories of `projects`. */
export async function gitActivity(
  projects: readonly { name: string; folders: readonly string[] }[],
  count: number,
  now = Date.now(),
): Promise<GitActivity> {
  const found = await Promise.all(
    projects.flatMap(({ name, folders }) =>
      folders.map(async (folder) => ({ name, top: await topOf(folder) })),
    ),
  );
  // Each repository once, for the first project that has it.
  const tops = new Map<string, string>();
  for (const { name, top } of found)
    if (top !== undefined && !tops.has(top)) tops.set(top, name);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (count - 1));
  const logs = await Promise.all(
    [...tops].map(async ([top, name]) => {
      const email = (
        await git(top, ["config", "user.email"]).catch(() => "")
      ).trim();
      if (email === "") return { name, commits: [] };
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
      return { name, commits: parseLog(text) };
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
  const seen = new Set<string>();
  const split = new Map<string, number>();
  for (const { name, commits } of logs)
    for (const commit of commits) {
      const day = byDate.get(dayOf(commit.at));
      if (day === undefined || seen.has(commit.hash)) continue;
      seen.add(commit.hash);
      day.commits += 1;
      additions += commit.additions;
      deletions += commit.deletions;
      split.set(name, (split.get(name) ?? 0) + 1);
    }
  return {
    days,
    commits: days.reduce((sum, day) => sum + day.commits, 0),
    additions,
    deletions,
    repositories: tops.size,
    projects: [...split]
      .map(([name, commits]) => ({ name, commits }))
      .sort((a, b) => b.commits - a.commits),
  };
}

type Cached = { at: number; value: GitHubItems };
const cache = new Map<string, Cached>();

/** Parses `gh search issues --json number,title,repository,url,updatedAt`. */
export function parseSearch(text: string): GitHubItem[] {
  const list = JSON.parse(text) as {
    number: number;
    title: string;
    repository?: { nameWithOwner?: string };
    url: string;
    updatedAt: string;
  }[];
  return list.map((item) => ({
    number: item.number,
    title: item.title,
    repository: item.repository?.nameWithOwner ?? "",
    url: item.url,
    updatedAt: Date.parse(item.updatedAt) || 0,
  }));
}

/** The owner's open pull requests with their checks and reviews, in one question: `gh search` tells neither. */
const PULLS = `query { search(query: "is:pr is:open archived:false author:@me sort:updated-desc", type: ISSUE, first: 20) { nodes { ... on PullRequest { number title url isDraft updatedAt reviewDecision headRefName headRepository { nameWithOwner } repository { nameWithOwner } commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } } }`;

/** Parses the answer to `PULLS`. */
export function parsePulls(text: string): GitHubItem[] {
  const { data } = JSON.parse(text) as {
    data: {
      search: {
        nodes: {
          number: number;
          title: string;
          url: string;
          isDraft: boolean;
          updatedAt: string;
          reviewDecision: string | null;
          repository: { nameWithOwner: string };
          headRefName: string;
          /** None when the fork is gone. */
          headRepository: { nameWithOwner: string } | null;
          commits: {
            nodes: {
              commit: { statusCheckRollup: { state: string } | null };
            }[];
          };
        }[];
      };
    };
  };
  return data.search.nodes.map((pull) => {
    const rollup = pull.commits.nodes[0]?.commit.statusCheckRollup;
    const checks = checksOf(rollup == null ? [] : [rollup]);
    const review = reviewOf(pull.reviewDecision ?? undefined);
    return {
      number: pull.number,
      title: pull.title,
      repository: pull.repository.nameWithOwner,
      url: pull.url,
      updatedAt: Date.parse(pull.updatedAt) || 0,
      draft: pull.isDraft,
      ...(checks === undefined ? {} : { checks }),
      ...(review === undefined ? {} : { review }),
      ...(pull.headRepository === null
        ? {}
        : {
            from: {
              repository: pull.headRepository.nameWithOwner,
              branch: pull.headRefName,
            },
          }),
    };
  });
}

/** The GitHub repository a remote's address names, as `owner/name`. */
export const repositoryAt = (remote: string): string | undefined =>
  /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(remote.trim())?.[1];

const remotes = new Map<string, { at: number; repository?: string }>();

/** The GitHub repository of a folder, by its remote `origin`; kept for ten minutes. */
async function repositoryOf(
  folder: string,
  now = Date.now(),
): Promise<string | undefined> {
  const hit = remotes.get(folder);
  if (hit !== undefined && now - hit.at < 600_000) return hit.repository;
  const remote = await git(folder, ["remote", "get-url", "origin"]).catch(
    () => "",
  );
  const repository = repositoryAt(remote);
  remotes.set(folder, {
    at: now,
    ...(repository === undefined ? {} : { repository }),
  });
  return repository;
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
      ? ["api", "graphql", "-f", `query=${PULLS}`]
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
    const text = await run("gh", args, 15_000);
    value = { items: kind === "pulls" ? parsePulls(text) : parseSearch(text) };
  } catch (error) {
    value = { items: [], problem: githubProblem(error) };
  }
  cache.set(kind, { at: now, value });
  return value;
}

type CheckNode = { status?: string; conclusion?: string; state?: string };

/** The owner's open pull requests, each with the project whose folder is its repository. */
export async function pullsOf(
  projects: readonly { id: string; folders: readonly string[] }[],
): Promise<GitHubItems> {
  const pulls = await githubItems("pulls");
  if (pulls.items.length === 0) return pulls;
  const owners = new Map<string, string>();
  await Promise.all(
    projects.map(async ({ id, folders }) => {
      const [folder] = folders;
      const name = folder && (await repositoryOf(folder));
      if (name && !owners.has(name)) owners.set(name, id);
    }),
  );
  return {
    ...pulls,
    items: pulls.items.map((item) => {
      const projectId = owners.get(item.repository);
      return projectId === undefined ? item : { ...item, projectId };
    }),
  };
}

/** The owner's open pull request from this branch of the folder's repository, if there is one. */
export async function pullFrom(
  folder: string,
  branch: string,
): Promise<GitHubItem | undefined> {
  const repository = await repositoryOf(folder);
  if (repository === undefined) return undefined;
  return (await githubItems("pulls")).items.find(
    ({ from }) =>
      from?.branch === branch &&
      // GitHub's names go by any case, and an address may be written in another.
      from.repository.toLowerCase() === repository.toLowerCase(),
  );
}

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
        ...fenced("gh", args, { folder }),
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
    value = { items: [], problem: githubProblem(error) };
  }
  projectCache.set(folder, { at: now, value });
  return value;
}

/** Why `gh` gave nothing, for the owner. */
function githubProblem(error: unknown): string {
  const { code, stderr = "" } = error as { code?: string; stderr?: string };
  if (code === "ENOENT") return "GitHub CLI (gh) is not installed.";
  if (/auth login|not logged/i.test(stderr))
    return "Sign in with gh auth login to see these.";
  if (
    /no git remote|not a git repository|none of the git remotes/i.test(stderr)
  )
    return "This project's folder is not a GitHub repository.";
  return "GitHub could not be reached.";
}
