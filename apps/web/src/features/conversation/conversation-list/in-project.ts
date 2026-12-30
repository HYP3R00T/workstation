// Which project a conversation belongs to.

import type {
  ConversationInfo,
  Project,
  Workspace,
} from "@workstation/protocol";
import { placeOf } from "@/state/workspace/workspace.ts";

/** Whether a conversation belongs to a project: in one of its sections, or a worker of its coordinator. */
export function inProject(
  workspace: Workspace,
  conversation: ConversationInfo,
  project: Project,
): boolean {
  if (
    project.coordinator !== undefined &&
    conversation.workerOf === project.coordinator
  )
    return true;
  return workspace.sections.some(
    (section) =>
      section.id === conversation.sectionId && section.projectId === project.id,
  );
}

/** Whether it is one of Athena's specialists: an agent with a lasting conversation outside every project. */
const isSpecialist = (
  item: ConversationInfo,
  { coordinator }: Workspace,
): boolean =>
  item.agent !== undefined &&
  item.delegatedBy !== undefined &&
  item.delegatedBy === coordinator &&
  item.sectionId === undefined &&
  item.workerOf === undefined;

/** Athena's specialists, by name. */
export const team = (workspace: Workspace): ConversationInfo[] =>
  workspace.conversations
    .filter((item) => item.archived !== true && isSpecialist(item, workspace))
    .sort((a, b) => a.title.localeCompare(b.title));

/** The conversations outside every project, with the coordinator's own workers and without its specialists. */
export const looseTalks = (workspace: Workspace): ConversationInfo[] =>
  workspace.conversations.filter(
    (item) =>
      item.id !== workspace.coordinator &&
      !isSpecialist(item, workspace) &&
      (item.workerOf === workspace.coordinator ||
        (item.sectionId === undefined && item.workerOf === undefined)),
  );

export function projectName(
  workspace: Workspace,
  conversation: ConversationInfo,
): string | undefined {
  return placeOf(workspace, conversation.id).project?.name;
}
