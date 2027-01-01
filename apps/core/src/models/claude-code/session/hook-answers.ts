// What a session (session.ts) answers Claude Code's hooks and its question for tools with, where that needs nothing it keeps.
import type { Tool } from "../../engine/ai.ts";
import {
  allowed,
  type HookSays,
  type McpTool,
  parsedOr,
  refused,
} from "./door.ts";
import type { Guard } from "./guard.ts";
import { doneThere, inputFrom, OWN_SERVER, switchOf } from "./names.ts";
import { CHANGE_LOST, notForHelpers } from "./notes.ts";

/** Whether a helper may take a step. */
export async function helperMay(
  guard: Guard,
  /** What is on for helpers. */
  helpers: ReadonlySet<string>,
  tool: string,
  input: Record<string, unknown>,
  helper: string,
  /** Given what the hooks want said beside its result. */
  told: (add: string[]) => void,
): Promise<HookSays> {
  if (tool.startsWith(`mcp__${OWN_SERVER}__`))
    return refused(
      "A helper cannot use Workstation's own tools. Say in your report what should be done with it.",
    );
  const by = switchOf(tool);
  const has = by === undefined || helpers.has(by) || guard.leads(helper, by);
  if (!has) return refused(notForHelpers(tool));
  try {
    const { why, args, add = [] } = await guard.helperStep(helper, tool, input);
    if (why !== undefined) return refused(why);
    const now = args === undefined ? input : inputFrom(tool, input, args);
    if (now === undefined) return refused(CHANGE_LOST);
    if (add.length > 0) told(add);
    return allowed(await guard.prepare(tool, now));
  } catch (error) {
    return refused(error instanceof Error ? error.message : String(error));
  }
}

/** A result on its way to the model: without secrets, and with what Workstation has to say about it. */
export function resultSays(
  guard: Guard,
  event: string,
  tool: string,
  input: Record<string, unknown>,
  response: unknown,
  /** What the owner's hooks made of it. */
  hooks: { changed: unknown; beside: readonly string[] },
): { says: HookSays; remark: string | undefined } {
  const text = JSON.stringify(response) ?? "";
  // Last of all: a hook cannot bring a secret back.
  const given =
    hooks.changed === undefined ? text : JSON.stringify(hooks.changed);
  const hidden = guard.mask(given);
  const remark = guard.remark(tool, input, text);
  const beside = [...(remark === undefined ? [] : [remark]), ...hooks.beside]
    .map(guard.mask)
    .join("\n\n");
  const says: Record<string, unknown> = {
    ...(beside === "" ? {} : { additionalContext: beside }),
    // A failure's text cannot be replaced: reach.ts sees to it that a command given secrets does not fail.
    ...(hidden === text || event !== "PostToolUse"
      ? {}
      : { updatedToolOutput: parsedOr(hidden) }),
  };
  return {
    remark,
    says:
      Object.keys(says).length === 0
        ? {}
        : { hookSpecificOutput: { hookEventName: event, ...says } },
  };
}

/** Workstation's tools as its MCP server lists them. */
export function toolsFor(
  tools: readonly Tool[],
  threads: boolean,
  guard: Guard,
): McpTool[] {
  return tools
    .filter(({ name }) => !doneThere(name, threads))
    .map(({ name, description, parameters }) => ({
      name,
      description,
      inputSchema: parameters,
      // Claude Code runs calls of a server side by side only where they say this. Several agents are to work at once.
      ...(name === "agent" ? { annotations: { readOnlyHint: true } } : {}),
      ...(guard.rare(name) ? {} : { _meta: { "anthropic/alwaysLoad": true } }),
    }));
}

/** The end of a round of steps, with this said to it first. */
export function goesOnWith(text: string): HookSays {
  return text === ""
    ? {}
    : {
        hookSpecificOutput: {
          hookEventName: "PostToolBatch",
          additionalContext: text,
        },
      };
}
