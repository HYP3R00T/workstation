// What a call that hands work to another agent was asked, read from its arguments, which may be cut
// short. The tool is `agent`.

/** A string field of JSON that may be cut off: its value so far, or undefined when the key is not there. */
export function fieldOf(json: string, key: string): string | undefined {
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

/** Whether a tool call hands work to a child conversation: not the agent tool's message, wait, stop and list. */
export function isHandoffCall(name: string, json: string | undefined): boolean {
  if (name !== "agent") return false;
  const action = json === undefined ? undefined : fieldOf(json, "action");
  return action === undefined || action === "start";
}

/**
 * What the call was asked: its agent and its task, from its arguments. Arguments cut short by their size
 * limit are no longer valid JSON, so each field is read from the text as far as it goes.
 */
export function delegateArgs(json: string | undefined): {
  agent?: string;
  task?: string;
} {
  if (json === undefined) return {};
  const found = {
    agent: fieldOf(json, "agent"),
    task: fieldOf(json, "task"),
  };
  return {
    ...(found.agent === undefined ? {} : { agent: found.agent }),
    ...(found.task === undefined ? {} : { task: found.task }),
  };
}

/** The task of an agent that was started in the background, which its call answers with (agent/tools/agent/start.ts in Core). */
export function startedTask(output: string | undefined): number | undefined {
  const found = /^Background agent (\d+) queued/.exec(output ?? "")?.[1];
  return found === undefined ? undefined : Number(found);
}
