// Projects and sections.

import {
  CreateProject,
  CreateSection,
  OpenCoordinator,
  SetAgents,
  SetSkills,
  SetTools,
  UpdateProject,
  UpdateSection,
} from "@workstation/protocol";
import { type Api, created } from "../router.ts";

export function projectsRoutes({ on, options }: Api): void {
  const { conversation } = options;
  on(
    "POST",
    "/api/projects",
    async (c) =>
      conversation.projects.createProject(await c.body(CreateProject)),
    created,
  );
  on("PATCH", "/api/projects/:id", async (c, id) =>
    conversation.projects.updateProject(id, await c.body(UpdateProject)),
  );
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
