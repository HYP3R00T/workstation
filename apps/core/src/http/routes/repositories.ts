// What git and GitHub say about the projects' folders.

import type { GitHubItems, ProjectRepositories } from "@workstation/protocol";
import { branchChanges, branchDiff } from "../../files/branch-changes.ts";
import {
  gitActivity,
  githubItems,
  projectGitHub,
  repositoryOf,
} from "../../files/git-home.ts";
import { repositorySummary } from "../../files/git-summary.ts";
import { RequestError } from "../../shared/errors.ts";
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
  on("GET", "/api/git/activity", (c) => {
    const project = c.query("project");
    return gitActivity(
      project === undefined
        ? conversation.workspace().projects
        : [projectOf(project)],
      c.count("days", 90),
    );
  });
  on("GET", "/api/github/pulls", async (): Promise<GitHubItems> => {
    const pulls = await githubItems("pulls");
    if (pulls.items.length === 0) return pulls;
    const owners = new Map<string, string>();
    await Promise.all(
      conversation.workspace().projects.map(async ({ id, folders }) => {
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
  });
  on("GET", "/api/github/issues", () => githubItems("issues"));
}
