// What git and GitHub say about the projects' folders.

import type {
  BranchPull,
  BranchWork,
  CurrentBranch,
  ProjectRepositories,
} from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import {
  branchChanges,
  branchDiff,
} from "../../computer/files/branch-changes.ts";
import {
  gitActivity,
  githubItems,
  projectGitHub,
  pullFrom,
  pullsOf,
} from "../../computer/files/git-home.ts";
import {
  branchWork,
  currentBranch,
  repositorySummary,
} from "../../computer/files/git-summary.ts";
import { folderFor } from "../../conversation/workspace/workspace.ts";
import type { Api, Call } from "../router.ts";

export function repositoriesRoutes({ on, projectOf, options }: Api): void {
  const { conversation } = options;
  on("GET", "/api/projects/:id/repositories", async (_, id) => {
    const found = await Promise.all(
      projectOf(id).folders.map((folder) => repositorySummary(folder)),
    );
    return {
      repositories: found.filter((item) => item !== undefined),
    } satisfies ProjectRepositories;
  });
  on("GET", "/api/projects/:id/github", (_, id) => {
    const folder = projectOf(id).folders[0];
    if (folder === undefined) return { items: [] };
    // A pull request from a worker's branch links back to that worker's conversation.
    const branches = new Map<string, number>();
    for (const item of conversation.workspace().conversations)
      if (item.checkout !== undefined)
        branches.set(item.checkout.branch, item.id);
    return projectGitHub(folder, branches);
  });
  /** Where a conversation's work is: a worker's own worktree, or its project's folder. */
  const folderOf = (id: number): string => {
    const { store, folders } = conversation;
    const stored = store.find(id);
    if (stored === undefined)
      throw new RequestError(404, "No such conversation.");
    const project = store.projectIdOf(id);
    const folder =
      stored.checkout?.path ??
      (project === undefined
        ? folders.folderOf(store.state, stored)
        : projectOf(project).folders[0]);
    if (folder === undefined)
      throw new RequestError(404, "This conversation has no repository.");
    return folder;
  };
  on("GET", "/api/conversations/:n/branch", (_, id) =>
    branchChanges(folderOf(id)),
  );
  on("GET", "/api/conversations/:n/branch/diff", (c, id) =>
    branchDiff(folderOf(id), c.query("path") ?? ""),
  );
  /** The folder that a conversation, or a new one of a project, works in. */
  const checkedOutFor = (c: Call): string | undefined => {
    const { store } = conversation;
    const project = c.query("project");
    if (project !== undefined) return projectOf(project).folders[0];
    const id = Number(c.query("conversation"));
    // A conversation outside every project has a folder too, but no branch of the owner's.
    return store.find(id) === undefined || store.projectIdOf(id) === undefined
      ? undefined
      : folderFor(store.state, store.find(id));
  };
  on("GET", "/api/git/branch", async (c): Promise<CurrentBranch> => {
    const folder = checkedOutFor(c);
    return folder === undefined ? {} : currentBranch(folder);
  });
  on("GET", "/api/git/branch/work", async (c): Promise<BranchWork> => {
    const folder = checkedOutFor(c);
    return folder === undefined ? {} : branchWork(folder);
  });
  on("GET", "/api/git/branch/pull", async (c): Promise<BranchPull> => {
    const folder = checkedOutFor(c);
    if (folder === undefined) return {};
    const { branch } = await currentBranch(folder);
    if (branch === undefined) return {};
    const pull = await pullFrom(folder, branch);
    return { branch, ...(pull === undefined ? {} : { pull }) };
  });
  on("GET", "/api/git/activity", (c) => {
    const project = c.query("project");
    return gitActivity(
      project === undefined
        ? conversation.workspace().projects
        : [projectOf(project)],
      c.count("days", 90),
    );
  });
  on("GET", "/api/github/pulls", () =>
    pullsOf(conversation.workspace().projects),
  );
  on("GET", "/api/github/issues", () => githubItems("issues"));
}
