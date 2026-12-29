// Workstation's own agents as helpers of Claude Code: each keeps its instructions, tools and model, and starts with
// nothing but the task it is given. Claude Code reads them from a file when it starts (`--agents`).

/** An agent of the owner's, a project's or a plugin's, as Claude Code starts it. */
export type HelperAgent = {
  description: string;
  prompt: string;
  /** Claude Code's names of the only tools it has; without them, those every helper here has. */
  tools?: string[];
  disallowedTools?: string[];
  model: string;
  effort?: string;
  maxTurns?: number;
};

export type HelperAgents = {
  agents: Readonly<Record<string, HelperAgent>>;
  /** Those that cannot run here, by name, and why. */
  unable: Readonly<Record<string, string>>;
};

export const NO_AGENTS: HelperAgents = { agents: {}, unable: {} };

/** Why the agent a step names cannot start; undefined where it can, or where Claude Code itself is to say. */
export function whyNotStarted(
  tool: string,
  input: Record<string, unknown>,
  { unable }: HelperAgents,
): string | undefined {
  if (tool !== "Agent") return undefined;
  const name = String(input.subagent_type ?? "");
  const why = Object.hasOwn(unable, name) ? unable[name] : undefined;
  return why === undefined
    ? undefined
    : `The ${name} agent did not run: ${why} Tell the person so, and do not do its part as if it had.`;
}
