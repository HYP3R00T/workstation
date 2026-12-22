// Tools, skills and agents as the groups and rows of a SwitchList. The level a list is for only decides what is on.
import type { AgentState, SkillState, ToolGroup } from "@workstation/protocol";
import { AgentFace } from "@/features/agents/AgentFace.tsx";
import type { SwitchItem, SwitchItems } from "./SwitchList.tsx";
import { groupSkills, switchable } from "./skill-groups.ts";
import { toolGroupIcon } from "./tool-icons.ts";

/** What a level says about one thing: whether it is on there, and anything else its row shows. */
type Look<T> = (
  thing: T,
) => Pick<SwitchItem, "on" | "follow" | "switchLabel" | "row">;

/** Tool groups; `T` is a tool with whatever the level knows about it. */
export function toolItems<T extends { name: string; label: string }>(
  groups: readonly (Pick<ToolGroup, "id" | "name" | "description"> & {
    tools: readonly T[];
  })[],
  look: Look<T>,
): SwitchItems[] {
  return groups.map((group) => {
    const Icon = toolGroupIcon(group.id);
    return {
      id: group.id,
      title: group.name,
      icon: <Icon />,
      hint: group.description,
      items: group.tools.map((tool) => ({
        name: tool.name,
        label: tool.label,
        ...look(tool),
      })),
    };
  });
}

export function skillItems(
  skills: readonly SkillState[],
  look: Look<SkillState>,
): SwitchItems[] {
  return groupSkills(skills).map((group) => ({
    id: group.id,
    title: group.title,
    items: group.skills.map((skill) => ({
      name: skill.name,
      key: skill.path,
      label: skill.name,
      fixed: !switchable(skill),
      ...look(skill),
    })),
  }));
}

/** Agents have no groups. Workstation's own profiles are not switched: a conversation has one by what it is. */
export function agentItems(
  agents: readonly AgentState[],
  look: Look<AgentState>,
): SwitchItem[] {
  return agents
    .filter((agent) => agent.status === "ok" && agent.scope !== "builtin")
    .map((agent) => {
      const { row, ...rest } = look(agent);
      return {
        name: agent.name,
        key: agent.path,
        label: agent.name,
        ...rest,
        row: { icon: <AgentFace agent={agent} className="size-4" />, ...row },
      };
    });
}
