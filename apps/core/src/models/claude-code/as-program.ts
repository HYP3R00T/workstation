// Claude Code as a program that answers (models/programs/program.ts).
import type { Program } from "../programs/program.ts";
import { namedPlainly } from "./connections/services.ts";
import { CLAUDE_CODE } from "./models.ts";
import { ownSkillName } from "./own-things/own-skills.ts";
import { OTHER_STEP } from "./session/names.ts";

/** A step with a tool of a service it is connected to. A plugin's server is there on both. */
const SERVICE = /^tool: (mcp__(?!plugin_)[^\s]+?)__/;

const serviceOf = (tool: string) =>
  namedPlainly(tool).replace(/ \([^(]*\)$/, "");

export const CLAUDE_PROGRAM: Program = {
  ...{ id: CLAUDE_CODE, name: "Claude Code", answers: "Claude Code" },
  provider: CLAUDE_CODE,
  shown: { leastThinking: "low", ownHelpers: true },
  ...{ finder: "ToolSearch", finds: true, sumsUp: true },
  ownHabits: true,
  ownStep: OTHER_STEP,
  skillName: ownSkillName,
  skillIn: (tool, { tool: step, input }) => {
    const skill = (input as { skill?: unknown } | undefined)?.skill;
    return tool === OTHER_STEP && step === "Skill" && typeof skill === "string"
      ? skill
      : undefined;
  },
  owns: (_, { id }) => id === CLAUDE_CODE,
  // It has the plugins' servers itself. Those from files in `mcp/` it gets from Workstation.
  brings: ({ plugin }) => plugin !== undefined,
  extras: ({ steps }, services) => {
    const used = steps(OTHER_STEP).flatMap(
      (text) => SERVICE.exec(text)?.[1] ?? [],
    );
    return [...new Set([...used, ...services].map(serviceOf))].sort();
  },
};
