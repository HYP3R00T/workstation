// Skills grouped by who they belong to (the project, any agent, one agent's own folders), so one switch can turn a
// whole group off. Used by Preferences › Skills, the project page, the setup sidebar and the `$` list.
import { SKILL_GROUPS, type SkillGroup } from "@workstation/protocol";

export type Grouped<T> = { id: SkillGroup; title: string; skills: T[] };

/** The skills split into their groups, in the order groups are listed; a group with none is left out. */
export function groupSkills<T extends { group: SkillGroup }>(
  skills: readonly T[],
): Grouped<T>[] {
  return SKILL_GROUPS.map(({ id, title }) => ({
    id,
    title,
    skills: skills.filter((skill) => skill.group === id),
  })).filter((group) => group.skills.length > 0);
}

/** A skill a switch can change: it works, and the model may call it. */
export const switchable = (skill: {
  status: string;
  modelInvocable: boolean;
}): boolean => skill.status === "ok" && skill.modelInvocable;

/** How many of a group's skills are on, out of those that have a switch. */
export function tally(
  skills: readonly {
    status: string;
    modelInvocable: boolean;
    enabled: boolean;
  }[],
): { on: number; of: number } {
  const own = skills.filter(switchable);
  return { on: own.filter((skill) => skill.enabled).length, of: own.length };
}

/** The title of a group, for tags in lists. */
export const groupTitle = (id: SkillGroup): string =>
  SKILL_GROUPS.find((group) => group.id === id)?.title ?? id;
