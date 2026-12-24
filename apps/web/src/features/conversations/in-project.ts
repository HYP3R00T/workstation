// Which project a conversation belongs to.

import type {
  ConversationInfo,
  Project,
  Workspace,
} from "@workstation/protocol";
import { placeOf } from "@/state/workspace.ts";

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

export function projectName(
  workspace: Workspace,
  conversation: ConversationInfo,
): string | undefined {
  return placeOf(workspace, conversation.id).project?.name;
}
