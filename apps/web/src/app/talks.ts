// Whom the person can talk to beside a studio: its project's coordinator, Athena, and the project's conversations.
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { inProject } from "@/features/conversations/in-project.ts";

export type Talk = { id: number; name: string };

export type Talks = {
  /** The coordinator, Athena, and a conversation from elsewhere while it is open, as when its agent showed the studio. */
  first: Talk[];
  /** The project's conversations, the last used first. */
  conversations: ConversationInfo[];
};

/** How many of the project's conversations show before View more. */
export const SHORT_TALKS = 5;

export function talksOf(
  workspace: Workspace | undefined,
  studio: { id: string; name: string },
  lead: number | undefined,
  selected: number | undefined,
): Talks {
  if (workspace === undefined) return { first: [], conversations: [] };
  const project = workspace.projects.find((item) => item.studio === studio.id);
  const conversations =
    project === undefined
      ? []
      : workspace.conversations
          .filter(
            (item) =>
              item.id !== lead &&
              item.id !== workspace.coordinator &&
              item.coordinatorOf === undefined &&
              item.sideOf === undefined &&
              item.archived !== true &&
              // As in the Projects list: the coordinator's own workers, not another agent's.
              (item.workerOf === undefined ||
                item.workerOf === project.coordinator) &&
              inProject(workspace, item, project),
          )
          .sort((a, b) => b.updatedAt - a.updatedAt);
  const other = workspace.conversations.find((item) => item.id === selected);
  const elsewhere =
    other !== undefined &&
    other.id !== lead &&
    other.id !== workspace.coordinator &&
    !conversations.includes(other);
  return {
    first: [
      ...(lead === undefined
        ? []
        : [{ id: lead, name: `${studio.name} coordinator` }]),
      { id: workspace.coordinator, name: workspace.profile.name },
      ...(elsewhere ? [{ id: other.id, name: other.title }] : []),
    ],
    conversations,
  };
}

/** The conversations to list: all, or the last few with the open one, which always shows. */
export function shownTalks(
  conversations: ConversationInfo[],
  all: boolean,
  selected: number | undefined,
): ConversationInfo[] {
  return all
    ? conversations
    : conversations.filter(
        (item, index) => index < SHORT_TALKS || item.id === selected,
      );
}

export function talkName(
  { first, conversations }: Talks,
  id: number | undefined,
): string | undefined {
  return (
    first.find((item) => item.id === id)?.name ??
    conversations.find((item) => item.id === id)?.title
  );
}
