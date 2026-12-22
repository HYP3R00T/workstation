// Which project a question belongs to.
import {
  projectOf,
  type StoredConversation,
  type WorkspaceState,
} from "../workspace.ts";

/** The project a conversation works for: its section's, the one it coordinates, or its coordinator's. */
export function projectAround(
  state: WorkspaceState,
  conversation: StoredConversation,
): WorkspaceState["projects"][number] | undefined {
  const byId = (id: string | undefined) =>
    id === undefined
      ? undefined
      : state.projects.find((project) => project.id === id);
  if (conversation.coordinatorOf !== undefined)
    return byId(conversation.coordinatorOf);
  if (conversation.workerOf !== undefined) {
    const parent = state.conversations.find(
      (item) => item.id === conversation.workerOf,
    );
    if (parent !== undefined && parent.id !== conversation.id)
      return projectAround(state, parent);
  }
  return projectOf(state, conversation).project;
}
