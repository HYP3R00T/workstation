import type { ConversationInfo, Workspace } from "@workstation/protocol";

/** What a conversation is called in its project's tab: the Lead by what it is, Athena by her name. */
export const titleOf = (
  workspace: Workspace | undefined,
  item: ConversationInfo | undefined,
): string =>
  item === undefined
    ? "Conversation"
    : item.id === workspace?.coordinator
      ? workspace.profile.name
      : item.coordinatorOf !== undefined
        ? "Lead"
        : item.title;
