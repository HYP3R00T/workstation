// What git and GitHub say about the projects' folders.

import type { CurrentBranch, ProjectRepositories } from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import {
  branchChanges,
  branchDiff,
} from "../../computer/files/branch-changes.ts";
import {
  gitActivity,
  githubItems,
  projectGitHub,
  pullsOf,
} from "../../computer/files/git-home.ts";
import {
  currentBranch,
  repositorySummary,
} from "../../computer/files/git-summary.ts";
import { folderFor } from "../../conversation/workspace/workspace.ts";
import type { Api } from "../router.ts";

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
  on("GET", "/api/git/branch", async (c): Promise<CurrentBranch> => {
    const { store } = conversation;
    const project = c.query("project");
    const id = Number(c.query("conversation"));
    // A conversation outside every project has a folder too, but no branch of the owner's.
    const folder =
      project !== undefined
        ? projectOf(project).folders[0]
        : store.find(id) === undefined || store.projectIdOf(id) === undefined
          ? undefined
          : folderFor(store.state, store.find(id));
    return folder === undefined ? {} : currentBranch(folder);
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
