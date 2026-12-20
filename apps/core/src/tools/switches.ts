// One way to read a switch. Tools, skills and agents are each switched at three levels: the defaults for every
// conversation, a project, and one conversation. The most specific level that says anything wins; where none does,
// the thing's own default stands. See docs/discovery/primitives.md.

/** Switches by name, one level of them. */
export type Switches = Readonly<Record<string, boolean>>;

/** The levels a conversation's switches come from, lowest first. */
export type SwitchLevels = {
  defaults?: Switches | undefined;
  project?: Switches | undefined;
  conversation?: Switches | undefined;
};

/** Whether `name` is on, and which level said so; `own` is its default, and `source` names it when no level spoke. */
export function switchAt<Source extends string>(
  name: string,
  levels: SwitchLevels,
  own: boolean,
  source: Source,
): {
  enabled: boolean;
  source: Source | "defaults" | "project" | "conversation";
} {
  for (const level of ["conversation", "project", "defaults"] as const) {
    const value = levels[level]?.[name];
    if (value !== undefined) return { enabled: value, source: level };
  }
  return { enabled: own, source };
}
