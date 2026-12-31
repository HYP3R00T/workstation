// The agents found on the machine: listed, switched, written and removed.
import { readdir } from "node:fs/promises";
import { join, parse } from "node:path";
import type {
  AgentDefCatalog,
  AgentState,
  Project,
  SaveAgentDef,
  SetAgentRoots,
  SetAgents,
} from "@workstation/protocol";
import { resolveAgents } from "../../agent/agents/switches.ts";
import { agentFolder } from "../../agent/agents/use.ts";
import { HostPart } from "../host/part.ts";
import { folderFor } from "../workspace/workspace.ts";
import { AgentsAdmin } from "./agent-folders.ts";

/** Names what each agent keeps for itself, for the page that lists them. */
const withOwn = (agents: readonly AgentState[]): Promise<AgentState[]> =>
  Promise.all(
    agents.map(async (agent) => {
      const folder = agentFolder(agent);
      if (folder === undefined) return agent;
      const found = await Promise.all(
        (["skills", "tools", "mcp"] as const).map((kind) =>
          readdir(join(folder, kind)).catch(() => []),
        ),
      );
      const own = found
        .flat()
        .filter((name) => !name.startsWith("."))
        .map((name) => parse(name).name);
      return own.length === 0 ? agent : { ...agent, own };
    }),
  );

export class AgentCatalog extends HostPart {
  get #admin(): AgentsAdmin {
    return new AgentsAdmin(this.env.agents, this.store);
  }

  /**
   * Every agent definition found, with the switches for new conversations; with a project, its folders' and switches
   * too; with a conversation, its own folder's and all three levels of switches.
   */
  async agentCatalog(
    projectId?: string,
    conversationId?: number,
  ): Promise<AgentDefCatalog> {
    const state = this.store.state;
    const stored =
      conversationId === undefined
        ? undefined
        : this.store.stored(state, conversationId);
    const project =
      projectId === undefined
        ? undefined
        : this.store.project(state, projectId);
    const scan = await this.env.agents.scan(
      stored === undefined ? project?.folders[0] : folderFor(state, stored),
    );
    const agents = await withOwn(
      resolveAgents(
        scan.agents,
        stored === undefined
          ? { defaults: state.agents, project: project?.agents }
          : this.host.switches.levels("agents", state, stored),
        stored === undefined
          ? { defaults: state.tools, project: project?.tools }
          : this.host.switches.levels("tools", state, stored),
      ),
    );
    return {
      agents,
      roots: scan.roots,
      defaults: state.agents ?? {},
      ...(state.startAs === undefined ? {} : { startAs: state.startAs }),
      removedRoots: (state.removedAgentRoots ?? []).length,
    };
  }

  /** The owner's agents that have a folder of their own, with their own skills, servers and tools in it. */
  async withFolders(): Promise<{ name: string; folder: string }[]> {
    const { agents } = await this.env.agents.scan(undefined);
    return agents.flatMap((agent) => {
      const folder = agent.status === "ok" ? agentFolder(agent) : undefined;
      return folder === undefined ? [] : [{ name: agent.name, folder }];
    });
  }

  async folderOf(name: string | undefined): Promise<string | undefined> {
    if (name === undefined) return undefined;
    return (await this.withFolders()).find((agent) => agent.name === name)
      ?.folder;
  }

  // Agent folders live in agent-folders.ts.

  async setAgentRoots(change: SetAgentRoots): Promise<AgentDefCatalog> {
    await this.#admin.setRoots(change);
    return this.agentCatalog();
  }

  /** Writes one of the owner's own agent definitions. */
  async saveAgentDef(input: SaveAgentDef): Promise<AgentDefCatalog> {
    await this.env.agents.save(input);
    return this.agentCatalog();
  }

  async deleteAgentDef(name: string): Promise<AgentDefCatalog> {
    await this.env.agents.remove(name);
    await this.host.team.fileGone(name);
    return this.agentCatalog();
  }

  /** Forgets every cached agent scan, for the Agents page's refresh. */
  refreshAgents(): void {
    this.env.agents.refresh();
  }

  async setDefaultAgents(change: SetAgents): Promise<AgentDefCatalog> {
    this.host.switches.checkNames("an agent", change.agents);
    await this.host.switches.setDefaultSwitches("agents", change.agents);
    if (change.startAs !== undefined) {
      const startAs = change.startAs ?? undefined;
      await this.store.update(async (state) => ({ ...state, startAs }));
    }
    return this.agentCatalog();
  }

  setProjectAgents(id: string, change: SetAgents): Promise<Project> {
    this.host.switches.checkNames("an agent", change.agents);
    return this.host.switches.setProjectSwitches(id, "agents", change.agents);
  }

  setConversationAgents(id: number, change: SetAgents): Promise<void> {
    this.host.switches.checkNames("an agent", change.agents);
    return this.host.switches.setConversationSwitches(
      id,
      "agents",
      change.agents,
    );
  }
}
