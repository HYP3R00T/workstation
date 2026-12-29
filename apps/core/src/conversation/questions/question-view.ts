// Which project a question belongs to, and which questions are kept.
import {
  projectOf,
  type StoredConversation,
  type StoredQuestion,
  type WorkspaceState,
} from "../workspace/workspace.ts";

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

/** How many resolved questions Core keeps, so a stale card can say what happened to its question. */
const RESOLVED_KEEP = 50;

/** Every unresolved question, and the newest resolved ones. */
export function keepQuestions(questions: StoredQuestion[]): StoredQuestion[] {
  const resolved = questions
    .filter((item) => item.resolution !== undefined)
    .sort((a, b) => (b.resolution?.at ?? 0) - (a.resolution?.at ?? 0))
    .slice(0, RESOLVED_KEEP);
  const kept = new Set(resolved.map((item) => item.key));
  return questions.filter(
    (item) => item.resolution === undefined || kept.has(item.key),
  );
}

/** The questions with this one resolved, unless it was already. */
export const settled = (
  questions: StoredQuestion[],
  key: string,
  resolution: NonNullable<StoredQuestion["resolution"]>,
): StoredQuestion[] =>
  keepQuestions(
    questions.map((item) => {
      if (item.key !== key || item.resolution !== undefined) return item;
      const { savedAt: _savedAt, ...rest } = item;
      return { ...rest, resolution };
    }),
  );
