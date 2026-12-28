// A project's conversations sorted into the board's columns by what each is doing now.
import type {
  AskQuestion,
  ConversationInfo,
  Item,
  Workspace,
} from "@workstation/protocol";
import type { Status } from "@workstation/ui";
import { type RunState, runState } from "@/state/conversations/run-state.ts";

type Column = "working" | "waiting" | "failed" | "new" | "done";

/** The columns in the order work moves through them, each in the colour of its state. */
export const COLUMNS: {
  id: Column;
  title: string;
  status: Status;
  empty: string;
}[] = [
  {
    id: "working",
    title: "Working",
    status: "working",
    empty: "Nothing is running.",
  },
  {
    id: "waiting",
    title: "Waiting on you",
    status: "waiting",
    empty: "No questions for you.",
  },
  { id: "failed", title: "Failed", status: "failed", empty: "Nothing failed." },
  {
    id: "new",
    title: "New result",
    status: "new",
    empty: "Every result is read.",
  },
  { id: "done", title: "Done", status: "done", empty: "Nothing done yet." },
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

export type Board = Record<Column, Card[]>;

function columnOf(card: Card): Column {
  switch (card.state.kind) {
    case "working":
    // A parked question is still a run under way, only out of "needs you".
    case "parked":
    case "queued":
      return "working";
    case "waiting":
      return "waiting";
    case "failed":
      return "failed";
    case "unread":
      return "new";
    default:
      return "done";
  }
}

/** The board of one project: each column's cards, the busiest first and the rest newest first. */
export function boardOf(
  workspace: Workspace,
  /** One project's conversations; none for every conversation, each labelled with its project. */
  projectId: string | undefined,
  unread: ReadonlySet<number>,
): Board {
  const sections = workspace.sections.filter(
    (section) => projectId === undefined || section.projectId === projectId,
  );
  const projectName = new Map(
    workspace.projects.map((project) => [project.id, project.name]),
  );
  const sectionName = new Map(
    sections.map((section) => [
      section.id,
      projectId === undefined
        ? (projectName.get(section.projectId) ?? section.name)
        : section.name,
    ]),
  );
  const byId = new Map(workspace.conversations.map((item) => [item.id, item]));
  const nameOf = (id: number | undefined): string | undefined =>
    id === undefined
      ? undefined
      : id === workspace.coordinator
        ? workspace.profile.name
        : byId.get(id)?.title;
  const board: Board = {
    working: [],
    waiting: [],
    failed: [],
    new: [],
    done: [],
  };
  for (const conversation of workspace.conversations) {
    if (
      conversation.archived === true ||
      conversation.sideOf !== undefined ||
      (projectId !== undefined &&
        (conversation.sectionId === undefined ||
          !sectionName.has(conversation.sectionId)))
    )
      continue;
    const from = nameOf(conversation.workerOf ?? conversation.delegatedBy);
    const card: Card = {
      conversation,
      state: runState(conversation, unread.has(conversation.id)),
      stopped: conversation.stopped === true,
      ...(projectId === undefined
        ? conversation.sectionId === undefined
          ? {}
          : { section: sectionName.get(conversation.sectionId) }
        : sections.length > 1 && conversation.sectionId !== undefined
          ? { section: sectionName.get(conversation.sectionId) }
          : {}),
      ...(from === undefined ? {} : { from }),
    };
    board[columnOf(card)].push(card);
  }
  const since = (card: Card) =>
    card.state.kind === "working" ? (card.state.since ?? 0) : 0;
  board.working.sort((a, b) => since(a) - since(b));
  for (const column of ["waiting", "failed", "new", "done"] as const)
    board[column].sort(
      (a, b) => b.conversation.updatedAt - a.conversation.updatedAt,
    );
  return board;
}

/** The text of the newest answer in a page of items, as one plain line. */
export function lastAnswer(items: readonly Item[]): string | undefined {
  for (const item of [...items].reverse()) {
    if (item.kind !== "assistant") continue;
    const text = item.blocks
      .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
      .join(" ")
      .replace(/[#*_`>]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (text !== "") return text;
  }
  return undefined;
}

/** The newest question the agent asked with `ask_human` in a page of items, if any. */
export function lastQuestion(items: readonly Item[]): string | undefined {
  for (const item of [...items].reverse()) {
    if (item.kind !== "assistant") continue;
    for (const block of [...item.blocks].reverse()) {
      if (block.type !== "toolCall" || block.name !== "ask_human") continue;
      try {
        const asked = JSON.parse(block.arguments.text) as Partial<AskQuestion>;
        if (typeof asked.title === "string" && asked.title.trim() !== "")
          return asked.title.trim();
      } catch {
        // Cut short or not JSON: no preview.
      }
    }
  }
  return undefined;
}
