// What the inbox lists: questions, proposals, results and failures from every project, newest first.

import type {
  InboxItem,
  Proposal,
  QuestionInfo,
  SpendingWait,
  WorkItem,
  Workspace,
} from "@workstation/protocol";
import type { Status } from "@workstation/ui";
import { useMemo } from "react";
import { failureText } from "@/features/conversation/conversation-list/RunStateMark.tsx";
import { createStore } from "@/lib/store.ts";
import { useNow } from "@/lib/use-now.ts";
import { useUnreadSet } from "@/state/conversations/run-state.ts";
import { boardOf } from "@/state/workspace/board.ts";
import { useNotToday } from "@/state/workspace/not-today.ts";
import { placeOf } from "@/state/workspace/workspace.ts";

const SAYS: Record<string, string> = {
  answered: "reported back",
  questions: "has questions",
  stopped: "stopped without finishing",
};

type Tab = "needs" | "today" | "all" | "work";

/** How each ledger state reads, and its icon. */
export const WORK_STATUS: Record<WorkItem["state"], Status> = {
  queued: "queued",
  running: "working",
  waiting_on_owner: "waiting",
  blocked: "parked",
  done: "done",
  failed: "failed",
};

export type Entry = {
  key: string;
  conversationId: number;
  title: string;
  /** Where it came from: the project, or Loose. */
  from: string;
  line: string;
  at: number;
  kind:
    | "question"
    | "error"
    | "report"
    | "schedule"
    | "studio"
    | "work"
    | "proposal"
    | "spending";
  unread: boolean;
  item?: InboxItem;
  /** A question Core holds for a worker (no live call carries it): the card answers this one. */
  question?: QuestionInfo;
  /** A row of the work ledger. */
  work?: WorkItem;
  /** A change an agent proposed, for the owner to approve or reject. */
  proposal?: Proposal;
  /** A spending limit that work waits at. */
  spending?: SpendingWait;
};

export const tabStore = createStore<Tab>("needs");

export const chosenStore = createStore<string | undefined>(undefined);

function startOfToday(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function useEntries(workspace: Workspace | undefined) {
  const now = useNow(30_000);
  const unreadSet = useUnreadSet();
  const entries = useMemo<Record<Tab, Entry[]>>(() => {
    if (workspace === undefined)
      return { needs: [], today: [], all: [], work: [] };
    const board = boardOf(workspace, undefined, unreadSet);
    const where = (id: number) =>
      placeOf(workspace, id).project?.name ?? "No project";
    /** What a waiting thread asks, in the question's own words. */
    const asked = (id: number) =>
      (workspace.questions ?? []).find(
        (info) => info.conversationId === id && info.state === "pending",
      )?.title;
    const needs: Entry[] = [
      ...board.waiting.map(
        (card): Entry => ({
          key: `c${card.conversation.id}`,
          conversationId: card.conversation.id,
          title: card.conversation.title,
          from: where(card.conversation.id),
          line: asked(card.conversation.id) ?? "Waiting on your answer",
          at: card.conversation.updatedAt,
          kind: "question",
          unread: true,
        }),
      ),
      // A question a coordinator asked for a worker leaves the coordinator working, so its run does not wait on it.
      ...(workspace.questions ?? []).flatMap((info): Entry[] =>
        info.detached === true && info.state !== "resolved"
          ? [
              {
                key: `q${info.key}`,
                conversationId: info.conversationId,
                title: info.title,
                from: where(info.conversationId),
                line: "Waiting on your answer",
                at: info.askedAt,
                kind: "question",
                unread: true,
                question: info,
              },
            ]
          : [],
      ),
      ...board.failed.map(
        (card): Entry => ({
          key: `c${card.conversation.id}`,
          conversationId: card.conversation.id,
          title: card.conversation.title,
          from: where(card.conversation.id),
          line:
            card.state.kind === "failed"
              ? `Failed: ${failureText(card.state.reason)}`
              : "Failed",
          at: card.conversation.updatedAt,
          kind: "error",
          unread: true,
        }),
      ),
    ];
    const spending = (workspace.spending ?? []).map(
      (wait): Entry => ({
        key: `s${wait.id}`,
        conversationId: wait.conversations[0] ?? workspace.coordinator,
        title: "Spending limit reached",
        from: "Spending",
        line: wait.text,
        at: wait.at,
        kind: "spending",
        unread: true,
        spending: wait,
      }),
    );
    const proposals = (workspace.proposals ?? []).map(
      (item): Entry => ({
        key: `p${item.id}`,
        conversationId: item.conversationId ?? workspace.coordinator,
        title: proposalTitle(item),
        from: item.offer === undefined ? "Proposal" : "Offer",
        line: item.reason,
        at: item.createdAt,
        kind: "proposal",
        unread: true,
        proposal: item,
      }),
    );
    const arrived = (workspace.inbox ?? []).map(
      (item): Entry => ({
        key: `i${item.id}`,
        conversationId: item.conversationId,
        title: item.title,
        from:
          item.scheduleId === undefined
            ? where(item.conversationId)
            : "Schedules",
        line:
          item.scheduleId !== undefined && item.outcome === "stopped"
            ? `Failed again: ${item.text}`
            : item.kind === "worker_report" && item.outcome !== undefined
              ? `${SAYS[item.outcome]}: ${item.text}`
              : item.text,
        at: item.at,
        kind:
          item.kind === "schedule" && item.outcome === undefined
            ? "schedule"
            : item.kind === "studio"
              ? "studio"
              : item.outcome === "questions"
                ? "question"
                : item.outcome === "stopped"
                  ? "error"
                  : "report",
        unread: item.read !== true,
        item,
      }),
    );
    const today = startOfToday(now);
    return {
      needs: [
        ...spending,
        ...needs,
        ...proposals,
        ...arrived.filter(
          (entry) =>
            entry.unread &&
            (entry.kind === "question" || entry.kind === "error"),
        ),
      ],
      today: arrived.filter(
        (entry) =>
          entry.at >= today &&
          entry.kind !== "question" &&
          entry.kind !== "error",
      ),
      all: arrived,
      work: (workspace.work ?? []).map(
        (row): Entry => ({
          key: `w${row.id}`,
          conversationId:
            row.conversationId ?? row.requestedBy ?? workspace.coordinator,
          title: row.title,
          from:
            workspace.projects.find((project) => project.id === row.projectId)
              ?.name ?? "No project",
          line: row.result ?? row.state.replaceAll("_", " "),
          at: row.updatedAt,
          kind: "work",
          unread: row.state !== "done" && row.state !== "failed",
          work: row,
        }),
      ),
    };
  }, [workspace, unreadSet, now]);
  return { entries, now };
}

/** The state an entry that needs you is in: a failure is red, everything else waits on you. */
export function entryStatus(entry: Entry): Status {
  return entry.kind === "error" ? "failed" : "waiting";
}

/** Opens the Inbox on one entry, as Home's pills do. */
export function chooseEntry(key: string): void {
  tabStore.set("needs");
  chosenStore.set(key);
}

/** What needs you: the Inbox's first tab without what is put off, the same on the rail, in the status bar and on Home. */
export function useNeedsYou(workspace: Workspace | undefined): Entry[] {
  const { needs } = useEntries(workspace).entries;
  const off = useNotToday();
  return useMemo(() => needs.filter(({ key }) => !off(key)), [needs, off]);
}

/** The chosen entry: the one picked, or the tab's first. */
export function useChosen(list: Entry[]) {
  const key = chosenStore.use();
  return list.find((entry) => entry.key === key) ?? list[0];
}

/** What a proposal does, in a few words; one Core already made says so. */
export function proposalTitle(proposal: Proposal): string {
  const { edit, note, auto: made } = proposal;
  if (proposal.offer !== undefined) return "Make something of this?";
  if (edit !== undefined)
    return `${edit.before === undefined ? "Add to" : "Change"} ${edit.kind === "instructions" ? `what ${edit.name} is told` : `${edit.kind} ${edit.name}`}`;
  if (note?.action === "remove") return "Drop a note";
  return made ? "Learned a note" : "Keep a note";
}
