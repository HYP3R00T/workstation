// Projects and sections.

import {
  CreateProject,
  CreateSection,
  OpenCoordinator,
  type ProjectLogos,
  SetAgents,
  SetSkills,
  SetTools,
  UpdateProject,
  UpdateSection,
  type UsedFolder,
} from "@workstation/protocol";
import { otherPrograms } from "../../agent/builtins/kernel.ts";
import { projectLogo } from "../../computer/files/project-logo.ts";
import { usedFolders } from "../../computer/other-programs/folders.ts";
import { changed } from "../../conversation/runs/recording.ts";
import { signedInAs } from "../../safety/auth/auth.ts";
import { type Api, created } from "../router.ts";

/** So far back a folder counts as one the owner works in. */
const LATELY_MS = 30 * 24 * 3_600_000;

export function projectsRoutes({ on, options }: Api): void {
  const { conversation } = options;
  on("GET", "/api/used-folders", async (): Promise<UsedFolder[]> => {
    const { env, store } = conversation;
    const talks = await otherPrograms.library?.places(Date.now() - LATELY_MS);
    return usedFolders(talks ?? [], {
      home: env.skills.userHome,
      taken: [
        store.root(),
        ...store.state.projects.flatMap(({ folders }) => folders),
      ],
    });
  });
  on("GET", "/api/project-logos", async (): Promise<ProjectLogos> => {
    const found = await Promise.all(
      conversation.store.state.projects.map(async ({ id, folders }) => {
        const [main] = folders;
        return [id, main && (await projectLogo(main))] as const;
      }),
    );
    return Object.fromEntries(
      found.flatMap(([id, logo]) => (logo ? [[id, logo] as const] : [])),
    );
  });
  on(
    "POST",
    "/api/projects",
    async (c) => {
      const project = await conversation.projects.createProject(
        await c.body(CreateProject),
      );
      changed(
        conversation.env.record,
        `folders of the project ${project.name}`,
        project.folders,
        signedInAs(c.session),
      );
      return project;
    },
    created,
  );
  on("PATCH", "/api/projects/:id", async (c, id) => {
    const patch = await c.body(UpdateProject);
    const project = await conversation.projects.updateProject(id, patch);
    if (patch.newWorktree !== undefined)
      changed(
        conversation.env.record,
        `what a new worktree of the project ${project.name} gets`,
        [
          ...(project.newWorktree?.copy ?? []),
          project.newWorktree?.run ?? "",
        ].filter((item) => item !== ""),
        signedInAs(c.session),
      );
    for (const key of ["folders", "sandbox", "network", "computer"] as const)
      if (patch[key] !== undefined)
        changed(
          conversation.env.record,
          `${key} of the project ${project.name}`,
          key === "network"
            ? (patch.network ?? ["any site"]).join(", ") || "no site"
            : patch[key],
          signedInAs(c.session),
        );
    return project;
  });
  on("DELETE", "/api/projects/:id", async (_, id) => {
    await conversation.projects.deleteProject(id);
    await options.secrets?.removeProject(id);
  });
  on("POST", "/api/projects/:id/coordinator", async (c, id) =>
    conversation.coordinators.openProjectCoordinator(
      id,
      await c.body(OpenCoordinator),
    ),
  );
  on("POST", "/api/projects/:id/coordinator/clear", (_, id) =>
    conversation.coordinators.clearProjectCoordinator(id),
  );
  on("PUT", "/api/projects/:id/skills", async (c, id) =>
    conversation.skills.setProjectSkills(id, await c.body(SetSkills)),
  );
  on("PUT", "/api/projects/:id/agents", async (c, id) =>
    conversation.agents.setProjectAgents(id, await c.body(SetAgents)),
  );
  on("PUT", "/api/projects/:id/tools", async (c, id) =>
    conversation.tools.setProjectTools(id, await c.body(SetTools)),
  );
  on(
    "POST",
    "/api/projects/:id/sections",
    async (c, id) =>
      conversation.projects.createSection(id, await c.body(CreateSection)),
    created,
  );
  on("PATCH", "/api/sections/:id", async (c, id) =>
    conversation.projects.updateSection(id, await c.body(UpdateSection)),
  );
  on("DELETE", "/api/sections/:id", async (_, id) => {
    await conversation.projects.deleteSection(id);
  });
}
