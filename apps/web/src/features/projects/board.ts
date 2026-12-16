// A project's conversations sorted into the board's columns by what each is doing now.
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { type RunState, runState } from "../conversations/run-state.ts";

export type Column = "working" | "waiting" | "attention" | "quiet";

export const COLUMNS: { id: Column; title: string; empty: string }[] = [
  { id: "working", title: "Working", empty: "Nothing is running." },
  { id: "waiting", title: "Waiting on you", empty: "No questions for you." },
  {
    id: "attention",
    title: "Needs a look",
    empty: "Nothing failed, stopped or finished unseen.",
  },
  { id: "quiet", title: "Quiet", empty: "No other conversations." },
];

export type Card = {
  conversation: ConversationInfo;
  state: RunState;
  /** Stopped before it answered, which the sidebar does not mark. */
  stopped: boolean;
  /** Its section, when the project has more than one. */
  section?: string;
  /** Who handed it its work: the coordinator's name, or another conversation's title. */
  from?: string;
};

function columnOf(card: Card): Column {
  switch (card.state.kind) {
    case "working":
      return "working";
    case "waiting":
      return "waiting";
    case "failed":
    case "unread":
      return "attention";
    default:
      return card.stopped ? "attention" : "quiet";
  }
}

/** The board of one project: each column's cards, the busiest first and the rest newest first. */
export function boardOf(
  workspace: Workspace,
  projectId: string,
  unread: ReadonlySet<number>,
): Record<Column, Card[]> {
  const sections = workspace.sections.filter(
    (section) => section.projectId === projectId,
  );
  const sectionName = new Map(
    sections.map((section) => [section.id, section.name]),
  );
  const byId = new Map(workspace.conversations.map((item) => [item.id, item]));
  const nameOf = (id: number | undefined): string | undefined =>
    id === undefined
      ? undefined
      : id === workspace.coordinator
        ? workspace.profile.name
        : byId.get(id)?.title;
  const board: Record<Column, Card[]> = {
    working: [],
    waiting: [],
    attention: [],
    quiet: [],
  };
  for (const conversation of workspace.conversations) {
    if (
      conversation.sectionId === undefined ||
      !sectionName.has(conversation.sectionId)
    )
      continue;
    const from = nameOf(conversation.workerOf ?? conversation.delegatedBy);
    const card: Card = {
      conversation,
      state: runState(conversation, unread.has(conversation.id)),
      stopped: conversation.stopped === true,
      ...(sections.length > 1
        ? { section: sectionName.get(conversation.sectionId) }
        : {}),
      ...(from === undefined ? {} : { from }),
    };
    board[columnOf(card)].push(card);
  }
  const since = (card: Card) =>
    card.state.kind === "working" ? (card.state.since ?? 0) : 0;
  board.working.sort((a, b) => since(a) - since(b));
  for (const column of ["waiting", "attention", "quiet"] as const)
    board[column].sort(
      (a, b) => b.conversation.updatedAt - a.conversation.updatedAt,
    );
  return board;
}
