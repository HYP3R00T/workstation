// The machine's own agents, skills and tools, and their switches for new conversations.

import {
  AllowTool,
  ConnectService,
  OpenSkillPath,
  OWNER_MESSAGE,
  SaveAgentDef,
  SetAgentRoots,
  SetAgentSchedule,
  SetAgents,
  SetSkillRoots,
  SetSkills,
  SetTools,
} from "@workstation/protocol";
import { otherPrograms } from "../../agent/builtins/kernel.ts";
import { RequestError } from "../../base/shared/errors.ts";
import type { Api } from "../router.ts";

export function switchesRoutes({ on, options }: Api): void {
  const { conversation, log } = options;
  on("GET", "/api/agent-defs", (c) => {
    const { conversation: open, project } = c.place();
    return conversation.agents.agentCatalog(project, open);
  });
  on("PUT", "/api/agent-defs", async (c) =>
    conversation.agents.saveAgentDef(await c.body(SaveAgentDef)),
  );
  on("DELETE", "/api/agent-defs", (c) =>
    conversation.agents.deleteAgentDef(c.query("name") ?? ""),
  );
  on("PUT", "/api/agent-defs/switches", async (c) =>
    conversation.agents.setDefaultAgents(await c.body(SetAgents)),
  );
  // The owner's own press is the yes that Athena asks for on a card.
  on("PUT", "/api/agent-defs/schedule", async (c) => {
    const { name, ...schedule } = await c.body(SetAgentSchedule);
    const { id } = await conversation.team.start(name, OWNER_MESSAGE, schedule);
    return { conversationId: id };
  });
  on("PUT", "/api/agent-defs/roots", async (c) =>
    conversation.agents.setAgentRoots(await c.body(SetAgentRoots)),
  );
  on("POST", "/api/agent-defs/refresh", () => {
    conversation.agents.refreshAgents();
    return conversation.agents.agentCatalog();
  });
  on("GET", "/api/skills", (c) =>
    conversation.skills.skillCatalog(c.query("project")),
  );
  on("PUT", "/api/skills", async (c) =>
    conversation.skills.setDefaultSkills(await c.body(SetSkills)),
  );
  on("PUT", "/api/skills/roots", async (c) =>
    conversation.skills.setSkillRoots(await c.body(SetSkillRoots)),
  );
  on("POST", "/api/skills/refresh", () => {
    conversation.skills.refreshSkills();
    return conversation.skills.skillCatalog();
  });
  on("GET", "/api/skills/file", (c) => {
    const path = c.query("path") ?? "";
    const file = c.query("file");
    return file === undefined
      ? conversation.skills.skillFile(path)
      : conversation.skills.skillFileContent(path, file);
  });
  on("POST", "/api/skills/open", async (c) => {
    const input = await c.body(OpenSkillPath);
    if (options.opener === undefined)
      throw new RequestError(
        501,
        "This computer has no file manager Core can open.",
      );
    const opened = await conversation.skills.skillPathToOpen(input.path);
    try {
      await options.opener.open(opened);
    } catch (error) {
      log.warn("file manager failed", { error: String(error) });
      throw new RequestError(500, "The file manager could not be opened.");
    }
    return { opened };
  });
  on("GET", "/api/tools", async () => {
    await conversation.making.readTools();
    return conversation.tools.toolCatalog();
  });
  on("PUT", "/api/tools/allow", async (c) =>
    conversation.tools.allowTool(await c.body(AllowTool)),
  );
  on("GET", "/api/services", (c) =>
    conversation.making.services(c.query("project")),
  );
  on("POST", "/api/services/:id", async (c, id) =>
    conversation.making.connectService(id, await c.body(ConnectService)),
  );
  on("DELETE", "/api/services/:id", (c, id) =>
    conversation.making.disconnectService(id, c.query("project")),
  );
  on("PUT", "/api/tools", async (c) =>
    conversation.tools.setDefaultTools(await c.body(SetTools)),
  );
  on("GET", "/api/tools/source", (c) =>
    conversation.tools.toolSource(c.query("name") ?? ""),
  );
  on("GET", "/api/tools/other-programs", async () => ({
    programs: (await otherPrograms.library?.there()) ?? [],
  }));
  on(
    "GET",
    "/api/tools/rtk",
    async (c) =>
      (await (c.flag("refresh")
        ? options.rtk?.refresh()
        : options.rtk?.status())) ?? { found: false },
  );
}
