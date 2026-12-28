// The agents the message box offers with `#`, and the one the open conversation has become. Core resolves `#name`; this
// only lists what it will accept (the agents switched on for the conversation) and reads how the active one looks.

import type { ActiveAgent, AgentDefCatalog } from "@workstation/protocol";
import { useMemo } from "react";
import { useFetched } from "@/lib/use-fetched.ts";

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
  const { conversation, project } = scope;
  const query =
    conversation !== undefined
      ? `?conversation=${conversation}`
      : project !== undefined
        ? `?project=${project}`
        : "";
  const catalog = useFetched<AgentDefCatalog>(
    enabled ? `/api/agent-defs${query}` : undefined,
    0,
    again,
  ).value;
  return useMemo(
    () =>
      (catalog?.agents ?? [])
        .filter(
          (agent) =>
            agent.status === "ok" && agent.enabled && agent.scope !== "builtin",
        )
        .map((agent) => ({ ...agent, mode: agent.mode ?? "be" })),
    [catalog],
  );
}

/** How the conversation's active agent looks and what it lacks; undefined while the conversation is itself. */
export function useActiveAgent(
  conversation: number | undefined,
  name: string | undefined,
  again: unknown,
): ActiveAgent | undefined {
  return (
    useFetched<{ agent: ActiveAgent | null }>(
      conversation === undefined || name === undefined
        ? undefined
        : `/api/conversations/${conversation}/agent`,
      0,
      again,
    ).value?.agent ?? undefined
  );
}
