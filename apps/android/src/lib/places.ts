// Projects and their conversations, and what each of them is doing.
import type {
  ConversationInfo,
  Project,
  QuestionInfo,
  Workspace,
} from "@workstation/protocol";

/** How far a worker of a worker is followed up to its project. */
const MOST_STEPS = 8;

/** The project a conversation belongs to; undefined for one outside every project. */
export function projectOf(
  workspace: Workspace,
  id: number,
): Project | undefined {
  let item = workspace.conversations.find((one) => one.id === id);
  for (let step = 0; step < MOST_STEPS && item !== undefined; step += 1) {
    const { sectionId, coordinatorOf, workerOf, sideOf }: ConversationInfo =
      item;
    const project =
      coordinatorOf ??
      workspace.sections.find((section) => section.id === sectionId)?.projectId;
    if (project !== undefined)
      return workspace.projects.find((one) => one.id === project);
    const from = workerOf ?? sideOf;
    item = workspace.conversations.find((one) => one.id === from);
  }
  return undefined;
}

const listed = (item: ConversationInfo) =>
  item.archived !== true && item.sideOf === undefined;

/** The conversations of a project, newest first, its Lead not among them; without a project, those of none. */
export const talksIn = (
  workspace: Workspace,
  project: string | undefined,
): ConversationInfo[] =>
  workspace.conversations
    .filter(
      (item) =>
        listed(item) &&
        item.id !== workspace.coordinator &&
        item.coordinatorOf === undefined &&
        projectOf(workspace, item.id)?.id === project,
    )
    .sort((a, b) => b.updatedAt - a.updatedAt);

export type State = "needs-you" | "failed" | "working" | "idle";

export function stateOf(item: ConversationInfo): State {
  if (item.busy)
    return item.waiting === true && item.parked !== true
      ? "needs-you"
      : "working";
  if (item.queued === true) return "working";
  return item.failure === undefined ? "idle" : "failed";
}

const ORDER: readonly State[] = ["needs-you", "failed", "working"];

/** The state of several conversations together: what asks for the owner comes before what goes on by itself. */
export function stateOfAll(items: readonly ConversationInfo[]): {
  state: State;
  count: number;
} {
  const states = items.map(stateOf);
  const state = ORDER.find((one) => states.includes(one)) ?? "idle";
  return { state, count: states.filter((one) => one === state).length };
}

export function stateWords(state: State, count = 1): string | undefined {
  switch (state) {
    case "needs-you":
      return count === 1 ? "Needs you" : `${count} need you`;
    case "failed":
      return count === 1 ? "Failed" : `${count} failed`;
    case "working":
      return count === 1 ? "Working" : `${count} working`;
    case "idle":
      return undefined;
  }
}

export const waiting = (workspace: Workspace): QuestionInfo[] =>
  (workspace.questions ?? [])
    .filter((item) => item.state === "pending")
    .sort((a, b) => a.askedAt - b.askedAt);

/** Who asks or is talked with: Athena, a project's Lead, or the conversation by its title. */
export function nameOf(workspace: Workspace, id: number): string {
  if (id === workspace.coordinator) return workspace.profile.name;
  const item = workspace.conversations.find((one) => one.id === id);
  const project = projectOf(workspace, id);
  if (item?.coordinatorOf !== undefined && project !== undefined)
    return project.name;
  return item?.title ?? "Conversation";
}

/** The line under that name. */
export function roleOf(workspace: Workspace, id: number): string | undefined {
  if (id === workspace.coordinator) return undefined;
  const item = workspace.conversations.find((one) => one.id === id);
  return item?.coordinatorOf === undefined
    ? projectOf(workspace, id)?.name
    : "Lead";
}
