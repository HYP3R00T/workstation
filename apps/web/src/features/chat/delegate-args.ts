// What a `delegate` call was asked, read from its arguments, which may be cut short, and from its output.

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
