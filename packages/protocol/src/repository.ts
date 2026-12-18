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
