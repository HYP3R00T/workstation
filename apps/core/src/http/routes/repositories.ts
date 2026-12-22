// What git and GitHub say about the projects' folders.

import type { ProjectRepositories } from "@workstation/protocol";
import {
  gitActivity,
  githubItems,
  projectGitHub,
} from "../../files/git-home.ts";
import { repositorySummary } from "../../files/git-summary.ts";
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
  on("GET", "/api/git/activity", (c) => {
    const project = c.query("project");
    return gitActivity(
      project === undefined
        ? conversation.workspace().projects
        : [projectOf(project)],
      c.count("days", 90),
    );
  });
  on("GET", "/api/github/pulls", () => githubItems("pulls"));
  on("GET", "/api/github/issues", () => githubItems("issues"));
}
