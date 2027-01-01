// A built-in tool that needs the person's word for one exact thing: it puts the question on a card, its call sleeps, and
// what they agreed to is what the card showed, also after a restart.
import type { AskQuestion } from "@workstation/protocol";
import type { Context } from "../../models/engine/chord-context.ts";
import type { ToolExecutionApi } from "../../models/engine/durable.ts";
import { ASK_TOOL, AskSignal, OWN_SIGNAL } from "../tools/ask.ts";
import type { AdminOps } from "./admin/ops.ts";
import { admin } from "./lent.ts";

/** The project a conversation is in, if any. */
export function projectHere(id: number) {
  const store = admin.ops?.host.store;
  const here = store?.projectIdOf(id);
  return store?.state.projects.find((project) => project.id === here);
}

/** What an agent finds and loads its other tools with: Claude Code has its own search. */
export const finder = ({ models, store }: AdminOps["host"], id: number) =>
  models.onClaude(store.state, store.find(id)) ? "ToolSearch" : "`abilities`";

/** What a tool returns while the person's answer is out. */
export const WAITING = {
  kind: "sleep" as const,
  signals: [AskSignal.key(OWN_SIGNAL)],
};

export type Said =
  | { kind: "wait" }
  /** They agreed to this question, as it was shown; `picked` is the option they chose, by its id. */
  | { kind: "yes"; question: AskQuestion; picked?: string }
  | { kind: "no"; why: string };

/**
 * Asks once per call. A question with options is agreed to by one whose effect is `approve`. `elsewhere` is where the person can do it themselves, for a helper, or an agent without
 * `ask_human`, to put in its report.
 */
export async function askPerson(
  asked: AskQuestion,
  elsewhere: string,
  api: ToolExecutionApi,
  context: Context,
): Promise<Said> {
  const host = admin.ops?.host;
  const id = Number(api.conversationId);
  const { tools } = await api.agent(context);
  if (
    host === undefined ||
    host.hooks.isHelper(id) ||
    !tools.some((tool) => tool.name === ASK_TOOL)
  )
    return {
      kind: "no",
      why: `"${asked.title}" needs the person's yes, and you cannot ask them. Say so in your report; they can do it in ${elsewhere}.`,
    };
  const kept = await api.memo<string>(
    "workstation.asked",
    JSON.stringify(asked),
    context,
  );
  const question = JSON.parse(kept) as AskQuestion;
  const state = await api.readSignal(AskSignal, OWN_SIGNAL, context);
  if (state === undefined) {
    host.questions.asks(id, api.callId, question, "own");
    return { kind: "wait" };
  }
  if (state.kind === "value" && state.value.outcome === "discuss")
    return {
      kind: "no",
      why: "The person wrote in the chat instead of answering: end your turn and read it.",
    };
  const said =
    state.kind === "value" && state.value.outcome === "answered"
      ? state.value.value
      : undefined;
  if (question.kind === "single") {
    const picked = question.options?.find(({ id }) => id === said);
    if (picked?.effect === "approve")
      return { kind: "yes", question, picked: picked.id };
  }
  return question.kind !== "single" && said === true
    ? { kind: "yes", question }
    : {
        kind: "no",
        why: "The person did not agree. Do not ask again, or do it another way, unless they tell you to.",
      };
}
