// A project's repositories at a glance, for its overview: the branch, how far it is from its upstream, how many files
// changed, and the last few commits. Core reads them with git; nothing here changes a repository.
import { z } from "zod";

export const RepositoryCommit = z.object({
  hash: z.string(),
  subject: z.string(),
  author: z.string(),
  /** When it was committed, in milliseconds since the epoch. */
  at: z.number(),
});
export type RepositoryCommit = z.infer<typeof RepositoryCommit>;

export const RepositorySummary = z.object({
  folder: z.string(),
  /** Absent on a detached HEAD. */
  branch: z.string().optional(),
  upstream: z.string().optional(),
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
  /** Files with changes not yet committed, untracked ones included. */
  changes: z.number().int().nonnegative(),
  commits: z.array(RepositoryCommit),
});
export type RepositorySummary = z.infer<typeof RepositorySummary>;

/** `GET /api/projects/:id/repositories`: one summary per project folder that is a git repository. */
export const ProjectRepositories = z.object({
  repositories: z.array(RepositorySummary),
});
export type ProjectRepositories = z.infer<typeof ProjectRepositories>;

/** One day of git activity, oldest first; `date` is the local calendar day, YYYY-MM-DD. */
export const GitDay = z.object({
  date: z.string(),
  commits: z.number().int().nonnegative(),
});
export type GitDay = z.infer<typeof GitDay>;

/**
 * `GET /api/git/activity?days=N`: the owner's own commits (by each repository's configured author email) across every
 * project's repositories and all their branches, a commit counted once however many folders hold it.
 */
export const GitActivity = z.object({
  days: z.array(GitDay),
  commits: z.number().int().nonnegative(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  /** How many repositories were read. */
  repositories: z.number().int().nonnegative(),
});
export type GitActivity = z.infer<typeof GitActivity>;

export const GitBranch = z.object({
  name: z.string(),
  /** When its tip was committed, in milliseconds since the epoch. */
  at: z.number(),
});
export type GitBranch = z.infer<typeof GitBranch>;

/** `GET /api/projects/:id/branches`: the branches of the project's first repository, newest first. */
export const ProjectBranches = z.object({
  folder: z.string(),
  /** Absent on a detached HEAD. */
  current: z.string().optional(),
  /** Uncommitted files: a switch is refused while there are any. */
  changes: z.number().int().nonnegative(),
  local: z.array(GitBranch),
  remote: z.array(GitBranch),
});
export type ProjectBranches = z.infer<typeof ProjectBranches>;

/** `POST /api/projects/:id/branches/switch`: check out a branch in the project's first repository. */
export const SwitchBranch = z.object({ name: z.string().min(1).max(250) });
export type SwitchBranch = z.infer<typeof SwitchBranch>;

/** One pull request or issue from GitHub, read with the owner's own `gh`. */
export const GitHubItem = z.object({
  number: z.number().int(),
  title: z.string(),
  repository: z.string(),
  url: z.string(),
  /** When it last changed, in milliseconds since the epoch. */
  updatedAt: z.number(),
  draft: z.boolean().optional(),
});
export type GitHubItem = z.infer<typeof GitHubItem>;

/**
 * `GET /api/github/pulls` and `GET /api/github/issues`: open pull requests the owner wrote, open issues assigned to
 * them. `problem` says why there is nothing to show (no `gh`, not signed in, offline).
 */
export const GitHubItems = z.object({
  items: z.array(GitHubItem),
  problem: z.string().optional(),
});
export type GitHubItems = z.infer<typeof GitHubItems>;

/** One open pull request or issue in a project's repository, for the project page's GitHub list. */
export const ProjectGitHubItem = z.object({
  kind: z.enum(["pull", "issue"]),
  number: z.number().int(),
  title: z.string(),
  url: z.string(),
  updatedAt: z.number(),
  author: z.string().optional(),
  draft: z.boolean().optional(),
  /** A pull request's checks, summed up. */
  checks: z.enum(["passing", "failing", "pending"]).optional(),
  /** A pull request's review: who moves next. */
  review: z.enum(["review", "changes", "approved"]).optional(),
  /** An issue's labels and comment count. */
  labels: z.array(z.string()).optional(),
  comments: z.number().int().optional(),
  /** The conversation that works on its branch, when a worker's checkout is on it. */
  conversationId: z.number().int().optional(),
});
export type ProjectGitHubItem = z.infer<typeof ProjectGitHubItem>;

/** `GET /api/projects/:id/github`: the project folder's repository's open pull requests and issues, through `gh`. */
export const ProjectGitHub = z.object({
  repository: z.string().optional(),
  items: z.array(ProjectGitHubItem),
  problem: z.string().optional(),
});
export type ProjectGitHub = z.infer<typeof ProjectGitHub>;
