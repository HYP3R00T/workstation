// What a conversation waits for from the person.
import type { QuestionInfo, Workspace } from "@workstation/protocol";

/** The question a conversation waits on: its own, or the one its Lead asked for it. */
export const questionFor = (
  workspace: Workspace | undefined,
  conversationId: number,
): QuestionInfo | undefined =>
  workspace?.questions?.find(
    (item) =>
      item.state === "pending" &&
      (item.conversationId === conversationId ||
        item.worker?.conversationId === conversationId),
  );
