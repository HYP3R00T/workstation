// The steps helpers inside Claude Code take, which Workstation does not show but writes down: what each was asked to do,
// from the question before it, and what came of it, from the one after.
import type { HookAsk, HookSays } from "../session/door.ts";

type Input = Record<string, unknown>;

/** Told of each step a helper took or was not let to take, with what it was asked to do. */
export type HelperDid = (
  helper: string,
  tool: string,
  input: Input,
  came: { outcome: "done" | "failed" | "refused"; said: string },
) => void;

/** What a step printed, as its result says it. */
function printed(response: unknown): string {
  if (typeof response === "string") return response;
  const { stdout, stderr } = (response ?? {}) as Input;
  return typeof stdout === "string"
    ? [stdout, stderr].filter(Boolean).join("\n")
    : (JSON.stringify(response) ?? "");
}

export class HelperSteps {
  readonly #tell: HelperDid;
  /** What was asked for, before it became a line inside the fence. */
  readonly #inputs = new Map<string, Input>();

  /** What hooks said as a step began, for beside its result. */
  readonly #added = new Map<string, string[]>();

  constructor(tell: HelperDid) {
    this.#tell = tell;
  }

  input(id: string): Input | undefined {
    return this.#inputs.get(id);
  }

  add(id: string, texts: string[]): void {
    this.#added.set(id, texts);
  }

  added(id: string): string[] {
    const texts = this.#added.get(id) ?? [];
    this.#added.delete(id);
    return texts;
  }

  /** A step it wants to take, and what Workstation says to it, which is passed on. */
  asked(ask: HookAsk, says: HookSays): HookSays {
    const { agent_type = "", tool_name = "", tool_input = {} } = ask;
    const { permissionDecisionReason: why } = (says.hookSpecificOutput ??
      {}) as { permissionDecisionReason?: string };
    if (why === undefined) this.#inputs.set(ask.tool_use_id ?? "", tool_input);
    else
      this.#tell(agent_type, tool_name, tool_input, {
        outcome: "refused",
        said: why,
      });
    return says;
  }

  /** A step that ended, with what Workstation noted on it. */
  did(ask: HookAsk, note: string | undefined): void {
    const { agent_type = "", tool_name = "", tool_use_id: id = "" } = ask;
    const input = this.#inputs.get(id) ?? ask.tool_input ?? {};
    this.#inputs.delete(id);
    this.#tell(agent_type, tool_name, input, {
      outcome: ask.hook_event_name === "PostToolUse" ? "done" : "failed",
      said: [printed(ask.tool_response ?? ask.error), note]
        .filter((text) => text !== undefined)
        .join("\n"),
    });
  }
}
