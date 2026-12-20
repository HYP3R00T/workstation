// What a call that hands work to another agent was asked, read from its arguments, which may be cut short, and from
// its output. The tool is `agent`; `subagent` and `delegate` are its names in conversations from before 2026-12-20.

/** A string field of JSON that may be cut off: its value so far, or undefined when the key is not there. */
function field(json: string, key: string): string | undefined {
  const match = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(
    json,
  );
  if (match === null) return undefined;
  try {
    return JSON.parse(`"${match[1]}"`) as string;
  } catch {
    return match[1];
  }
}

/** The coding agents installed as programs, and "auto" for the owner's order of them. */
const OUTSIDE = new Set(["claude-code", "codex", "antigravity", "auto"]);

/**
 * How a tool call hands work over: to a coding agent on this machine (`outside`), to a child conversation (`child`),
 * or not at all (any other tool, and the agent tool's message, wait, stop and list).
 */
export function handoffKind(
  name: string,
  json: string | undefined,
): "outside" | "child" | undefined {
  if (name === "delegate") return "outside";
  if (name === "subagent") return "child";
  if (name !== "agent") return undefined;
  const action = json === undefined ? undefined : field(json, "action");
  if (action !== undefined && action !== "start") return undefined;
  const agent = json === undefined ? undefined : field(json, "agent");
  return agent !== undefined && OUTSIDE.has(agent) ? "outside" : "child";
}

/**
 * What the call was asked: its agent, its task and its mode, from its arguments. Arguments cut short by their size
 * limit are no longer valid JSON, so each field is read from the text as far as it goes.
 */
export function delegateArgs(json: string | undefined): {
  agent?: string;
  task?: string;
  mode?: string;
} {
  if (json === undefined) return {};
  const found = {
    agent: field(json, "agent"),
    task: field(json, "task"),
    mode: field(json, "mode"),
  };
  return {
    ...(found.agent === undefined ? {} : { agent: found.agent }),
    ...(found.task === undefined ? {} : { task: found.task }),
    ...(found.mode === undefined ? {} : { mode: found.mode }),
  };
}

/** The agent a delegate call's output names, for calls whose arguments are not at hand. */
export function agentInOutput(output: string | undefined): string | undefined {
  const name = /^…?(Antigravity|Codex|Claude Code)\b/m.exec(output ?? "")?.[1];
  return name === undefined
    ? undefined
    : name === "Claude Code"
      ? "claude-code"
      : name.toLowerCase();
}
