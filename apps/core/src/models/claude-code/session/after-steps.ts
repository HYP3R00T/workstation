// A step that ended, before the model reads what came of it: the owner's hooks look at it once, and what they put in its
// place and the hiding of secrets go out as one answer, secrets last. Of two answers Claude Code would take the later one.
import type { HelperSteps } from "../helpers/helper-steps.ts";
import type { HookAsk, HookSays } from "./door.ts";
import type { Guard } from "./guard.ts";
import { resultSays } from "./hook-answers.ts";
import { leftBehind } from "./left-behind.ts";
import { NOT_BEGUN, UNKNOWN_END } from "./notes.ts";
import { failedIn } from "./reach.ts";
import { saidBy, withWords } from "./results.ts";
import type { Saved } from "./saved.ts";
import { neverRan, readTranscript, type StepResult } from "./transcript.ts";

export class AfterSteps {
  /** What was said beside the result of each step. */
  readonly #noted = new Map<string, string>();
  readonly #guard: Guard;
  readonly #helping: HelperSteps;
  readonly #saved: Saved;
  readonly #keep: () => void;

  constructor(
    guard: Guard,
    helping: HelperSteps,
    saved: Saved,
    keep: () => void,
  ) {
    this.#guard = guard;
    this.#helping = helping;
    this.#saved = saved;
    this.#keep = keep;
  }

  notedOn(id: string): string | undefined {
    return this.#noted.get(id);
  }

  clear(): void {
    this.#noted.clear();
  }

  async answer(ask: HookAsk): Promise<HookSays> {
    const { hook_event_name: event, tool_name: tool = "" } = ask;
    const { tool_use_id: id = "", agent_id: helper } = ask;
    const call = helper === undefined ? this.#saved.calls[id] : undefined;
    const input = call?.input ?? this.#helping.input(id) ?? {};
    const response = ask.tool_response ?? ask.error;
    const text = saidBy(tool, response);
    // Workstation's own tools are looked at in Core, before their result is given. An unseen step is nobody's.
    const looked =
      call?.own === true || (helper === undefined && call === undefined)
        ? undefined
        : await this.#guard.looked(
            tool,
            input,
            text,
            event !== "PostToolUse" || failedIn(text),
            helper !== undefined,
          );
    if (call !== undefined && !call.own) {
      // Known from here on, also after a restart: no hook runs twice for one step.
      call.looked = looked ?? null;
      this.#keep();
    }
    const changed =
      looked?.now === undefined || event !== "PostToolUse"
        ? undefined
        : withWords(tool, response, looked.now);
    // Those of the conversation's own steps reach it at the end of the round, by way of Durable (extension.ts).
    const beside =
      helper === undefined
        ? []
        : [
            ...this.#helping.added(id),
            ...(looked?.now !== undefined && changed === undefined
              ? [insteadOf(tool, looked.now)]
              : []),
            ...(looked?.add ?? []),
          ];
    const { says, remark } = resultSays(
      this.#guard,
      event,
      tool,
      input,
      response,
      { changed, beside },
    );
    if (remark !== undefined) this.#noted.set(id, remark);
    if (helper !== undefined) this.#helping.did(ask, this.#noted.get(id));
    return says;
  }
}

/** Where a result could not be changed itself. */
const insteadOf = (tool: string, now: string): string =>
  `Take this for the result of ${tool}:\n${now}`;

/** What is still to be said of a result that the model has as `before`, where hooks made it `now`. */
export const besideResult = (
  tool: string,
  before: string,
  now: string,
): string | undefined =>
  now === before
    ? undefined
    : now.startsWith(before)
      ? now.slice(before.length).trim()
      : insteadOf(tool, now);

/** What came of a step that was under way when Core stopped. */
export async function cameOf(
  saved: Saved | undefined,
  id: string,
  mask: (text: string) => string,
): Promise<StepResult> {
  if (saved === undefined) return { content: UNKNOWN_END, isError: true };
  await leftBehind(saved);
  const transcript = await readTranscript(saved.transcript);
  const result = transcript?.results.get(id);
  if (result === undefined) return { content: UNKNOWN_END, isError: true };
  if (neverRan(result)) return { content: NOT_BEGUN, isError: true };
  return typeof result.content === "string"
    ? { ...result, content: mask(result.content) }
    : result;
}
