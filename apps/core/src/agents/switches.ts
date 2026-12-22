// Agent switches: which found agents are on for a conversation. Three levels, as for skills: the defaults, a project and
// the conversation; a found, usable agent is on unless a level switches it off. The design note is
// docs/discovery/agents-registry-and-modes.md, section 1.
import type { AgentDef, AgentSource, AgentState } from "@workstation/protocol";
import { switchAt } from "../shared/switches.ts";

/** Agent switches by name, one level of them. */
export type AgentSwitches = Readonly<Record<string, boolean>>;
export type AgentLevels = {
  defaults?: AgentSwitches | undefined;
  project?: AgentSwitches | undefined;
  conversation?: AgentSwitches | undefined;
};

/** Each agent's switch for one conversation. */
export function resolveAgents(
  agents: readonly AgentDef[],
  levels: AgentLevels,
): AgentState[] {
  return agents.map((agent) => {
    // An agent that cannot be used has no switch.
    const { enabled, source } = switchAt<AgentSource>(
      agent.name,
      agent.status === "ok" ? levels : {},
      agent.status === "ok",
      "agent",
    );
    return { ...agent, enabled, source };
  });
}

/** The agents that are found, usable and switched on. */
/**
 * The agents a conversation can become or start by name: found, usable, switched on, and not one of Workstation's
 * own profiles, which Core gives a conversation by what it is (Athena, a coordinator, a worker).
 */
export const switchedOn = (agents: readonly AgentState[]): AgentState[] =>
  agents.filter(
    (agent) =>
      agent.enabled && agent.status === "ok" && agent.scope !== "builtin",
  );
