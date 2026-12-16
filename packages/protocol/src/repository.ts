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
