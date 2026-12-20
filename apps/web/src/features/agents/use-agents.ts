// The agents the message box offers with `#`, and the one the open conversation has become. Core resolves `#name`; this
// only lists what it will accept (the agents switched on for the conversation) and reads how the active one looks.
import type { ActiveAgent, AgentDefCatalog } from "@workstation/protocol";
import { useEffect, useState } from "react";

/** One agent in the `#` list. */
export type AgentRef = {
  name: string;
  description: string;
  /** `ask` agents run as subagents: `#name` needs a task after it. */
  mode: "be" | "ask";
  avatar?: string | undefined;
  color?: string | undefined;
};

/** The agents switched on for a conversation (or a new one in a project), refreshed when `again` changes. */
export function useAgents(
  enabled: boolean,
  scope: { conversation?: number | undefined; project?: string | undefined },
  again: unknown,
): readonly AgentRef[] {
  const [agents, setAgents] = useState<readonly AgentRef[]>([]);
  const { conversation, project } = scope;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` is the reason to read again
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const query =
      conversation !== undefined
        ? `?conversation=${conversation}`
        : project !== undefined
          ? `?project=${project}`
          : "";
    void fetch(`/api/agent-defs${query}`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: AgentDefCatalog | undefined) => {
        if (!current || body === undefined) return;
        setAgents(
          body.agents
            .filter(
              (agent) =>
                agent.status === "ok" &&
                agent.enabled &&
                agent.scope !== "builtin",
            )
            .map(({ name, description, mode, avatar, color }) => ({
              name,
              description,
              mode: mode ?? "be",
              avatar,
              color,
            })),
        );
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [enabled, conversation, project, again]);
  return agents;
}

/** How the conversation's active agent looks and what it lacks; undefined while the conversation is itself. */
export function useActiveAgent(
  conversation: number | undefined,
  name: string | undefined,
  again: unknown,
): ActiveAgent | undefined {
  const [agent, setAgent] = useState<ActiveAgent>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` is the reason to read again
  useEffect(() => {
    if (conversation === undefined || name === undefined) {
      setAgent(undefined);
      return;
    }
    let current = true;
    void fetch(`/api/conversations/${conversation}/agent`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: { agent: ActiveAgent | null } | undefined) => {
        if (current && body !== undefined) setAgent(body.agent ?? undefined);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [conversation, name, again]);
  return name === undefined ? undefined : agent;
}
