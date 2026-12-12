// Using agent definitions: the lookup Core installs so tools can find a conversation's agents, the prompt's agents
// list, and how an agent's instructions reach the child that plays it. The design note is
// docs/discovery/agents-personas-and-project-coordinator.md, section 4.3.
import type { configure, ToolRegistration } from "@earendil-works/pi-durable";
import type { AgentDef, PersonaDef } from "@workstation/protocol";
import { personaText } from "./personas.ts";
import { agentLine } from "./scan.ts";

/** Core sets this when it starts; the default knows no agents, so tools work without it (tests of other parts). */
export const agentDefs: {
  /** The usable agents for a conversation, nearest definition first. */
  lookup: (conversationId: number) => Promise<AgentDef[]>;
  /** The usable personas for a conversation. */
  personas: (conversationId: number) => Promise<PersonaDef[]>;
  /**
   * What a conversation's workers run with, when that differs from a copy of its own agent: a project coordinator's
   * workers get the project's ordinary tools and instructions, not the coordinator's. Undefined means a plain copy.
   */
  worker: (
    conversationId: number,
  ) => { tools: ToolRegistration[]; instructions: string } | undefined;
} = {
  lookup: async () => [],
  personas: async () => [],
  worker: () => undefined,
};

/** An agent by name among the usable ones, or why not. */
export function findAgent(
  defs: readonly AgentDef[],
  name: string,
): { agent: AgentDef } | { error: string } {
  const usable = defs.filter((def) => def.status === "ok");
  const agent = usable.find((def) => def.name === name);
  if (agent !== undefined) return { agent };
  return {
    error:
      usable.length === 0
        ? `No agent is called "${name}": none are defined. Leave agent out to use a plain subagent.`
        : `No agent is called "${name}". Agents: ${usable.map((def) => def.name).join(", ")}.`,
  };
}

/** The task as the child gets it: who it is, its instructions, then the task. The child keeps this conversation's tools. */
export function agentTask(
  agent: AgentDef,
  task: string,
  persona?: PersonaDef,
): string {
  return [
    `You are the ${agent.name} agent: ${agent.description.replace(/\s+/g, " ").trim()}`,
    ...(persona === undefined ? [] : ["", personaText(persona)]),
    ...(agent.instructions === "" ? [] : ["", agent.instructions]),
    "",
    "Task:",
    task,
  ].join("\n");
}

/** The agents list for the prompt, within a budget of characters; undefined when there are none. */
export function agentsList(
  defs: readonly AgentDef[],
  budget = 6000,
): string | undefined {
  const usable = defs.filter((def) => def.status === "ok");
  if (usable.length === 0) return undefined;
  const lines: string[] = [];
  let size = 0;
  for (const def of usable) {
    const line = agentLine(def);
    if (size + line.length + 1 > budget) break;
    lines.push(line);
    size += line.length + 1;
  }
  return [
    "Agents you can start by name with the subagent tool's `agent` argument (or background_agent's); each plays its role on the task you give it:",
    "",
    ...lines,
  ].join("\n");
}

/** The persona an agent names, when it is usable. */
export function personaOf(
  agent: AgentDef,
  personas: readonly PersonaDef[],
): PersonaDef | undefined {
  return agent.persona === undefined
    ? undefined
    : personas.find(
        (persona) => persona.name === agent.persona && persona.status === "ok",
      );
}

/** How a child differs from a copy of its parent's agent: without the tools that start or ask, and for a coordinator's workers, with the project's ordinary tools and instructions. */
export function childChange(
  parentId: number,
  remove: readonly ToolRegistration[],
): Parameters<typeof configure>[2] {
  const worker = agentDefs.worker(parentId);
  if (worker === undefined) return { tools: { remove } };
  return {
    tools: worker.tools.filter(
      (tool) => !remove.some((gone) => gone.name === tool.name),
    ),
    instructions: worker.instructions,
  };
}

/**
 * Core sets `register` so a child a coordinator starts becomes a worker conversation: filed under the coordinator,
 * listed in the sidebar, openable and steerable. A call from anything but a coordinator is ignored.
 */
export const workers: {
  register: (parentId: number, childId: number, task: string) => Promise<void>;
} = { register: async () => {} };
