// The programs that answer, and which one does with a model. The model of a conversation decides it, for that
// conversation alone.
import type { ModelRef, RunsOn } from "@workstation/protocol";
import { CLAUDE_PROGRAM } from "../claude-code/as-program.ts";
import { PI } from "./pi.ts";
import type { Program, ToolPlace } from "./program.ts";

const PROGRAMS: readonly Program[] = [CLAUDE_PROGRAM, PI];

type Model = Pick<ModelRef, "provider"> | undefined;

/** The program whose own models a provider's are. */
export const programOfProvider = (provider: string): Program | undefined =>
  PROGRAMS.find((program) => program.provider === provider);

/** The program that answers with a model. */
export const programOf = (model: Model): Program =>
  (model && programOfProvider(model.provider)) ?? PI;

/** The others: what only they have is not there with this one. */
export const othersThan = (program: Program): Program[] =>
  PROGRAMS.filter((other) => other !== program);

/** Whether a step, of whichever program, ran the skill of this name. Undefined for a step that runs none. */
export function skillRun(
  tool: string,
  args: Readonly<Record<string, unknown>>,
): ((name: string) => boolean) | undefined {
  for (const { skillIn, skillName } of PROGRAMS) {
    const ran = skillIn?.(tool, args);
    if (ran !== undefined)
      return (name) => ran === name || ran === skillName?.(name);
  }
  return undefined;
}

const ownerOf = (tool: string, group: ToolPlace) =>
  PROGRAMS.find((program) => program.owns(tool, group));

/** The only program a tool is offered with; undefined for one that is there with each. */
export const onlyOn = (tool: string, group: ToolPlace): RunsOn | undefined =>
  ownerOf(tool, group)?.id;

/** Whether an agent goes without a tool because of the program it runs on. */
export function lacks(
  tool: string,
  group: ToolPlace,
  program: Program | undefined,
): boolean {
  if (program === undefined) return false;
  const owner = ownerOf(tool, group);
  return program.brings(group) || (owner !== undefined && owner !== program);
}
