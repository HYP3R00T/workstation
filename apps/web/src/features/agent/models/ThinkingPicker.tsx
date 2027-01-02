// Choosing a model and a thinking level: for one conversation, or (with no conversation, as in a new one not yet
// started) the defaults new conversations start with.
import type {
  AnswerLength,
  ConversationInfo,
  ProviderState,
  Workspace,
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

export function chooseModel(
  model: { provider: string; modelId: string },
  conversation?: number,
) {
  return conversation === undefined
    ? call("PUT", "/api/model", model)
    : changeModel(conversation, model);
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

/** What the model menu shows: the providers' state, and the account chosen for the conversation alone. */
export type Setting = ProviderState & { account?: string | undefined };

/** The providers' state with one conversation's own model, thinking level and provider controls in place of the defaults. */
export function settingOf(
  state: ProviderState | undefined,
  conversation: ConversationInfo | undefined,
): Setting | undefined {
  if (state === undefined || conversation === undefined) return state;
  return {
    ...state,
    model: conversation.model,
    account: conversation.account,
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

/** The same for a new conversation in this section: its project may start them with a model and level of its own. */
export function settingOfNew(
  state: ProviderState | undefined,
  workspace: Workspace | undefined,
  section: string | undefined,
): ProviderState | undefined {
  const project = workspace?.sections.find((item) => item.id === section);
  const starts = project && workspace?.starts?.[project.projectId];
  return state && { ...state, ...starts };
}
