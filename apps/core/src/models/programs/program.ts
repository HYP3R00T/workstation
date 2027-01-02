// What Workstation needs to know of a program that answers, such as Claude Code. All outside the programs' own folders ask
// for this, and never which program it is (docs/develop/claude-code.md, The boundary).
import type { ProviderProgram, RunsOn } from "@workstation/protocol";

/** The group a tool is in. */
export type ToolPlace = { id: string; plugin?: string | undefined };

/** The steps a conversation took, from the record. */
export type Used = {
  /** Which of these tools it used. */
  tools(names: readonly string[]): string[];
  /** What the record has of its steps with one tool. */
  steps(tool: string): string[];
};

export type Program = {
  id: RunsOn;
  name: string;
  /** What answers, as a sentence to an agent or a person calls it. */
  answers: string;
  /** The provider its own models are listed under; none where it takes those of all others. */
  provider?: string;
  /** What the page is told of it, with that provider. */
  shown?: ProviderProgram;
  /** What an agent finds and loads its other tools with. */
  finder: string;
  /** It looks for tools by itself, without one of Workstation's. */
  finds: boolean;
  /** It keeps its own session short, so Workstation makes no summary by itself. */
  sumsUp: boolean;
  /** It is told by its maker how to work well, such as to check a change, so Workstation does not say it again. */
  ownHabits: boolean;
  /** The tool its own steps are shown as, where it has tools and services that Workstation has not. */
  ownStep?: string;
  /** What it calls a skill of Workstation's that it runs itself. Without this the skill's text goes along. */
  skillName?: (name: string) => string;
  /** The name of the skill that one of its own steps ran, as it calls it; undefined for any other step. */
  skillIn?: (
    tool: string,
    args: Readonly<Record<string, unknown>>,
  ) => string | undefined;
  /** Whether this tool is there only with it. */
  owns(tool: string, group: ToolPlace): boolean;
  /** Whether it has the tools of this group already, and is not given them. */
  brings(group: ToolPlace): boolean;
  /** What a conversation used, or its agent's file names (`services`), that only it has, as a person calls it. */
  extras(used: Used, services: readonly string[]): string[];
};

/** What the owner's hooks made of a step's result. */
export type LookedAt = {
  /** Said beside it. */
  add: string[];
  /** In its place, without secrets. */
  now?: string;
  /** It counts as failed: a hook held it back. */
  stopped?: boolean;
  /** The hooks that put something in its place. */
  by: string[];
};

/** A program that takes steps itself and waits there for the owner's hooks. */
export type TakesSteps = {
  /**
   * What they made of a step's result already; undefined while they have not looked. `got` is what the model read, and
   * without `now` what they put in its place is there.
   */
  lookedAt(id: string, got: string): LookedAt | null | undefined;
  /** How many of a conversation's first messages and results it has only in short, as it summed them up. */
  shortUntil(conversation: number): number;
};
