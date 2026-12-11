// Choosing a model and a thinking level: for one conversation, or (with no conversation, as in a new one not yet
// started) the defaults new conversations start with.
import type { ConversationInfo, ProviderState } from "@workstation/protocol";
import { call } from "@/lib/api.ts";

export function chooseThinking(level: string, conversation?: number) {
  return call(
    "PUT",
    conversation === undefined
      ? "/api/thinking"
      : `/api/conversations/${conversation}/thinking`,
    { level },
  );
}

export function chooseModel(
  model: { provider: string; modelId: string },
  conversation?: number,
) {
  return call(
    "PUT",
    conversation === undefined
      ? "/api/model"
      : `/api/conversations/${conversation}/model`,
    model,
  );
}

/** The providers' state with one conversation's own model and thinking level in place of the defaults. */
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
  };
}
