// An agent file's `tools`, as this app has them. A file written for Claude Code names Read, Grep, Glob, Write, Edit and
// Bash; those map to the tools Workstation offers. A name that maps to nothing is ignored and shown as a warning on the
// agent. An agent's tools only narrow the conversation's: a tool that is switched off stays off.
import type { AgentToolProblem } from "@workstation/protocol";
import { nowNamed } from "../../base/shared/renamed-tools.ts";
import { servicesOf } from "../../models/claude-code/connections/services.ts";
import { OTHER_STEP } from "../../models/claude-code/session/names.ts";
import { expandTools } from "../profiles/profiles.ts";

/**
 * Claude Code's tool names, lower-cased, and ours. Grep and Glob only read files here, so they map to `read`: a
 * read-only agent must not be given the shell to search with.
 */
const CLAUDE_TOOLS: Readonly<Record<string, readonly string[]>> = {
  read: ["read"],
  grep: ["read"],
  glob: ["read"],
  write: ["write"],
  edit: ["edit"],
  multiedit: ["edit"],
  bash: ["bash", "commands"],
  agent: ["agent"],
  task: ["agent"],
  // The three tools `agent` replaced on 2026-12-20, which agent files written before then may still name.
  subagent: ["agent"],
  background_agent: ["agent"],
  delegate: ["agent"],
};

/** The tools a file rules out, by our names, a group's or Claude's. Without Grep an agent still reads. */
export const ruledOut = (
  names: readonly string[] | undefined,
  groupTools: (id: string) => readonly string[] | undefined,
): Set<string> =>
  expandTools(
    names?.flatMap((name) => {
      const claude = name.trim().toLowerCase();
      if (claude === "grep" || claude === "glob") return [];
      return CLAUDE_TOOLS[claude] ?? [nowNamed(name)];
    }),
    groupTools,
  );

/** The tools of `available` that an agent's file leaves: those it lists, without those it rules out. */
export function leftBy<T extends { name: string }>(
  file: {
    tools?: readonly string[] | undefined;
    disallowedTools?: readonly string[] | undefined;
  },
  available: readonly T[],
  groupTools: (id: string) => readonly string[] | undefined,
): T[] {
  const has = (name: string) => available.some((tool) => tool.name === name);
  const never = ruledOut(file.disallowedTools, groupTools);
  // A connected service's tool that it names runs as a step of Claude Code's own.
  const service = servicesOf(file, has).only?.length;
  return narrowTools(
    file.tools === undefined || !service
      ? file.tools
      : [...file.tools, OTHER_STEP],
    available,
    has,
  ).tools.filter((tool) => !never.has(tool.name));
}

/** A name from an agent file as the tool names it stands for here; none when it is not a tool this app has. */
export function mapToolName(
  name: string,
  has: (tool: string) => boolean,
): string[] {
  const own = name.trim();
  // The shell comes with the tool that reads what it runs in the background.
  if (has(own) && own !== "bash") return [own];
  const mapped = CLAUDE_TOOLS[own.toLowerCase()] ?? [];
  return mapped.filter(has);
}

/**
 * The tools an agent leaves a conversation with: those of `available` it lists, by our names or Claude's. With no
 * list the conversation's own stay. `problems` lists each named tool the agent cannot have: `off` when it is a tool
 * here that the conversation has switched off, `unknown` when it is not one.
 */
export function narrowTools<T extends { name: string }>(
  listed: readonly string[] | undefined,
  available: readonly T[],
  exists: (tool: string) => boolean,
): { tools: T[]; problems: AgentToolProblem[] } {
  if (listed === undefined) return { tools: [...available], problems: [] };
  const allowed = new Set<string>();
  const problems: AgentToolProblem[] = [];
  for (const name of listed) {
    const mapped = mapToolName(name, exists);
    if (mapped.length === 0) {
      problems.push({ name, problem: "unknown" });
      continue;
    }
    const on = mapped.filter((tool) =>
      available.some((item) => item.name === tool),
    );
    for (const tool of on) allowed.add(tool);
    // The first is the tool itself, the rest only go with it.
    if (!on.some((tool) => tool === mapped[0]))
      problems.push({ name, problem: "off" });
  }
  return {
    tools: available.filter((tool) => allowed.has(tool.name)),
    problems,
  };
}
