// The agents a new conversation can start as, as choices of a setting.
import type { AgentDefCatalog } from "@workstation/protocol";

/** The agents a new conversation can start as: usable, switched on, and not ones that only run as a child. */
export function startChoices(
  catalog: AgentDefCatalog | undefined,
  current: string | undefined,
): { value: string; label: string }[] {
  const names = (catalog?.agents ?? [])
    .filter(
      (agent) =>
        agent.scope !== "builtin" &&
        agent.status === "ok" &&
        agent.enabled &&
        agent.mode !== "ask",
    )
    .map((agent) => agent.name);
  // A choice whose agent is gone stays in the list, so it can be seen and changed.
  if (current !== undefined && current !== "none" && !names.includes(current))
    names.push(current);
  return names.map((name) => ({ value: name, label: name }));
}
