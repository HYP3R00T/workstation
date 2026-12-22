// One way to read a switch. Tools, skills and agents are each switched at three levels: the defaults for every
// conversation, a project, and one conversation. The most specific level that says anything wins; where none does,
// the thing's own default stands. See docs/discovery/primitives.md.

/** Switches by name, one level of them. */
export type Switches = Readonly<Record<string, boolean>>;

/** The levels a conversation's switches come from, lowest first. */
export type SwitchLevels = {
  defaults?: Switches | undefined;
  project?: Switches | undefined;
  /** What the conversation's profile switches on or off by default: above the project, below its own switches. */
  profile?: Switches | undefined;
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
  // A profile level is given only for tools, whose own source type names it.
  source: Source | "defaults" | "project" | "conversation";
} {
  for (const level of [
    "conversation",
    "profile",
    "project",
    "defaults",
  ] as const) {
    const value = levels[level]?.[name];
    if (value !== undefined)
      return { enabled: value, source: level as Source | "defaults" };
  }
  return { enabled: own, source };
}
