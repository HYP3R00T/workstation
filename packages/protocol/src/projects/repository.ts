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

/**
 * `GET /api/git/branch?conversation=` or `?project=`: what is checked out in the folder a conversation works in, or a new
 * one of the project would. All absent without a project or a repository; `commit`, shortened, stands for a branch on a
 * detached HEAD.
 */
export const CurrentBranch = z.object({
  folder: z.string().optional(),
  branch: z.string().optional(),
  commit: z.string().optional(),
});
export type CurrentBranch = z.infer<typeof CurrentBranch>;

/**
 * `GET /api/git/branch/work`, asked like the one above: what is not committed there, and how far the branch is from its
 * upstream. `branch` says which one was read; empty without a project or a repository.
 */
export const BranchWork = RepositorySummary.pick({
  branch: true,
  upstream: true,
  ahead: true,
  behind: true,
  changes: true,
}).partial();
export type BranchWork = z.infer<typeof BranchWork>;

export const ListedBranch = z.object({
  /** Its whole name in git, which says whether it is a remote's: `refs/heads/dev`. */
  ref: z.string(),
  name: z.string(),
  /** Its last commit, in milliseconds since the epoch. */
  at: z.number(),
  /** The folder of another worktree that has it checked out: it cannot be switched to elsewhere. */
  openIn: z.string().optional(),
});
export type ListedBranch = z.infer<typeof ListedBranch>;

/** `GET /api/git/branches`, asked like `GET /api/git/branch`: the repository's worktrees and branches, newest first. */
export const Branches = z.object({
  worktrees: z.array(
    z.object({
      path: z.string(),
      /** Absent on a detached HEAD, where `commit` stands for it. */
      branch: z.string().optional(),
      commit: z.string().optional(),
      /** The one that was asked about. */
      here: z.boolean().optional(),
      /** The conversation that works there. */
      conversation: z.number().int().optional(),
    }),
  ),
  local: z.array(ListedBranch),
  /** Those of remotes, as last fetched, without a local branch of that name. */
  remote: z.array(ListedBranch),
  /** The branch changes something, so there is something to review. */
  changes: z.boolean(),
});
export type Branches = z.infer<typeof Branches>;

/**
 * `POST /api/git/switch`: checks out a branch of that list where a conversation, or a new one of the project, works.
 * 409 with the reason when git cannot without losing something. 423 while an agent works there: `anyway` says that the
 * owner wants it all the same.
 */
export const SwitchBranch = z.object({
  conversation: z.number().int().optional(),
  project: z.string().optional(),
  ref: z.string().min(1).max(1000),
  anyway: z.boolean().optional(),
});
export type SwitchBranch = z.infer<typeof SwitchBranch>;

export const BranchFile = z.object({
  /** From the top of the repository. */
  path: z.string(),
  kind: z.enum(["added", "changed", "removed"]),
  /** Lines; absent for a file that is not text. */
  added: z.number().int().optional(),
  removed: z.number().int().optional(),
});
export type BranchFile = z.infer<typeof BranchFile>;

/**
 * `GET /api/conversations/:id/branch`: what the branch in the conversation's folder changes since it left the one it came
 * from, with what is not committed yet. `GET /api/conversations/:id/branch/diff?path=` has one file's lines.
 */
export const BranchChanges = z.object({
  folder: z.string(),
  /** Absent on a detached HEAD. */
  branch: z.string().optional(),
  /** The branch it is compared with; absent when there is only what is not committed. */
  against: z.string().optional(),
  commits: z.number().int().nonnegative(),
  files: z.array(BranchFile),
  /** Files left out of the list, when there are very many. */
  more: z.number().int().nonnegative(),
});
export type BranchChanges = z.infer<typeof BranchChanges>;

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
  /** The commits by project, most first, those with none left out. A repository in two projects counts for the first. */
  projects: z.array(
    z.object({ name: z.string(), commits: z.number().int().nonnegative() }),
  ),
});
export type GitActivity = z.infer<typeof GitActivity>;

/** One pull request or issue from GitHub, read with the owner's own `gh`. */
export const GitHubItem = z.object({
  number: z.number().int(),
  title: z.string(),
  repository: z.string(),
  url: z.string(),
  /** When it last changed, in milliseconds since the epoch. */
  updatedAt: z.number(),
  draft: z.boolean().optional(),
  /** A pull request's checks, summed up. */
  checks: z.enum(["passing", "failing", "pending"]).optional(),
  /** A pull request's review: who moves next. */
  review: z.enum(["review", "changes", "approved"]).optional(),
  /** The project whose folder is this repository. */
  projectId: z.string().optional(),
  /** The branch a pull request comes from, and the repository that has it: a fork, or the same one. */
  from: z.object({ repository: z.string(), branch: z.string() }).optional(),
});
export type GitHubItem = z.infer<typeof GitHubItem>;

/**
 * `GET /api/git/branch/pull`, asked like `GET /api/git/branch`: the open pull request the owner wrote from the branch
 * checked out there. Absent when there is none, and when GitHub cannot be asked.
 */
export const BranchPull = z.object({
  branch: z.string().optional(),
  pull: GitHubItem.optional(),
});
export type BranchPull = z.infer<typeof BranchPull>;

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
