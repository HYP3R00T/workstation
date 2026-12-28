// Which space a conversation belongs to: its project's, or Athena's for those outside every project.
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { ATHENA } from "@/state/window/tab-moves.ts";

/** How far a worker of a worker is followed up. */
const MOST_STEPS = 8;

/** The key of the space a conversation is in; undefined while it is not listed. */
export function spaceOf(
  workspace: Workspace | undefined,
  id: number | undefined,
): string | undefined {
  let item = workspace?.conversations.find((other) => other.id === id);
  if (workspace === undefined || item === undefined) return undefined;
  for (let step = 0; step < MOST_STEPS && item !== undefined; step += 1) {
    if (item.coordinatorOf !== undefined) return item.coordinatorOf;
    const { sectionId, workerOf, sideOf }: ConversationInfo = item;
    const section = workspace.sections.find((other) => other.id === sectionId);
    if (section !== undefined) return section.projectId;
    const from: number | undefined = workerOf ?? sideOf;
    item = workspace.conversations.find((other) => other.id === from);
  }
  return ATHENA;
}

/** The Lead of a space; false when its project is gone. */
export function leadIn(
  workspace: Workspace,
  key: string,
): number | undefined | false {
  if (key === ATHENA) return workspace.coordinator;
  const project = workspace.projects.find((item) => item.id === key);
  return project === undefined ? false : project.coordinator;
}

/** The conversations of a space that a list may show: not archived ones, and not side chats. */
export const talksIn = (workspace: Workspace, key: string) =>
  workspace.conversations.filter(
    (item) =>
      item.archived !== true &&
      item.sideOf === undefined &&
      spaceOf(workspace, item.id) === key,
  );
