// Choosing a model and a thinking level: for one conversation, or (with no conversation, as in a new one not yet
// started) the defaults new conversations start with.
import type {
  AnswerLength,
  ConversationInfo,
  ProviderState,
} from "@workstation/protocol";
import { call } from "@/lib/api.ts";
import { changeModel } from "./ChangeProgram.tsx";

export function chooseThinking(level: string, conversation?: number) {
  return call(
    "PUT",
    conversation === undefined
      ? "/api/thinking"
      : `/api/conversations/${conversation}/thinking`,
    { level },
  );
}

/** `state` has the model there is now. */
export function chooseModel(
  model: { provider: string; modelId: string },
  state: Pick<ProviderState, "model">,
  conversation?: number,
) {
  return conversation === undefined
    ? call("PUT", "/api/model", model)
    : changeModel(conversation, state.model, model);
}

/** The Fast switch or the answer length: for one conversation, or the defaults new conversations start with. */
export function chooseOptions(
  change: { fast?: boolean | null; answerLength?: AnswerLength | null },
  conversation?: number,
) {
  return conversation === undefined
    ? call("PUT", "/api/model-options", change)
    : call("PATCH", `/api/conversations/${conversation}`, change);
}

/** The providers' state with one conversation's own model, thinking level and provider controls in place of the defaults. */
export function settingOf(
  state: ProviderState | undefined,
  conversation: ConversationInfo | undefined,
): ProviderState | undefined {
  if (state === undefined || conversation === undefined) return state;
  return {
    ...state,
    model: conversation.model,
    thinkingLevel: conversation.thinkingLevel,
    thinkingLevels: conversation.thinkingLevels,
    fast: conversation.fast === true,
    ...(conversation.answerLength === undefined
      ? {}
      : { answerLength: conversation.answerLength }),
    ...(conversation.controls === undefined
      ? {}
      : { controls: conversation.controls }),
  };
}
