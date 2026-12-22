// The Inbox: a list in the side column (Needs you, Done today, All) and the chosen item in the main area, answered in
// place. A question shows its options there and the answer goes straight to the thread, which keeps running; a
// failure or a report says what happened and opens its thread. The Work tab is the work ledger: what was handed out
// and where it stands. Keys: J and K move, 1 to 9 answer, E marks it done, Enter opens the thread.
import type {
  InboxItem,
  Proposal,
  QuestionInfo,
  WorkItem,
  Workspace,
} from "@workstation/protocol";
import {
  Button,
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Hint,
  Kbd,
  PageHeader,
  Segmented,
  type Status,
  StatusIcon,
} from "@workstation/ui";
import {
  BotIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleXIcon,
  ClockIcon,
  ExternalLinkIcon,
  InboxIcon,
  LayoutGridIcon,
  MessageCircleQuestionIcon,
  Undo2Icon,
} from "lucide-react";
import { useEffect, useMemo } from "react";
import { AskCard } from "@/features/chat/AskCard.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { failureText } from "@/features/conversations/RunStateMark.tsx";
import { useUnreadSet } from "@/features/conversations/run-state.ts";
import { placeOf, workspaceApi } from "@/features/conversations/workspace.ts";
import { boardOf } from "@/features/projects/board.ts";
import { ago } from "@/features/projects/ProjectBoard.tsx";
import { useNow } from "@/features/projects/ProjectPage.tsx";
import { createStore } from "@/lib/store.ts";
import { decideProposal, markInboxRead, updateWork } from "./inbox.ts";

function KindIcon({ item }: { item: InboxItem }) {
  const className = "size-4 shrink-0";
  if (item.kind === "schedule")
    return <ClockIcon className={cn(className, "text-muted-foreground")} />;
  if (item.kind === "studio")
    return (
      <LayoutGridIcon className={cn(className, "text-muted-foreground")} />
    );
  if (item.outcome === "questions")
    return (
      <MessageCircleQuestionIcon className={cn(className, "text-warning")} />
    );
  if (item.outcome === "stopped")
    return <CircleXIcon className={cn(className, "text-destructive")} />;
  return <BotIcon className={cn(className, "text-muted-foreground")} />;
}

const SAYS: Record<string, string> = {
  answered: "reported back",
  questions: "has questions",
  stopped: "stopped without finishing",
};

type Tab = "needs" | "today" | "all" | "work";

/** How each ledger state reads, and its icon. */
const WORK_STATUS: Record<WorkItem["state"], Status> = {
  queued: "new",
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
    | "proposal";
  unread: boolean;
  item?: InboxItem;
  /** A question Core holds for a worker (no live call carries it): the card answers this one. */
  question?: QuestionInfo;
  /** A row of the work ledger. */
  work?: WorkItem;
  /** A change an agent proposed, for the owner to approve or reject. */
  proposal?: Proposal;
};

const tabStore = createStore<Tab>("needs");
const chosenStore = createStore<string | undefined>(undefined);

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
      placeOf(workspace, id).project?.name ?? "Loose";
    const needs: Entry[] = [
      ...board.waiting.map(
        (card): Entry => ({
          key: `c${card.conversation.id}`,
          conversationId: card.conversation.id,
          title: card.conversation.title,
          from: where(card.conversation.id),
          line: "Waiting on your answer",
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
    const proposals = (workspace.proposals ?? [])
      .filter(
        (item) =>
          item.state === "pending" ||
          (item.auto === true &&
            item.state === "applied" &&
            item.decidedAt === undefined),
      )
      .map(
        (item): Entry => ({
          key: `p${item.id}`,
          conversationId: item.conversationId ?? workspace.coordinator,
          title: proposalTitle(item),
          from: "Proposal",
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
        from: where(item.conversationId),
        line:
          item.kind === "worker_report" && item.outcome !== undefined
            ? `${SAYS[item.outcome]}: ${item.text}`
            : item.text,
        at: item.at,
        kind:
          item.kind === "schedule"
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
              ?.name ?? "Loose",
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

/** How many things need you: the Inbox's first tab, the same count on the rail and in the status bar. */
/** Opens the Inbox on one entry, as Home's card does. */
export function chooseEntry(key: string): void {
  tabStore.set("needs");
  chosenStore.set(key);
}

export function useNeedsYouCount(workspace: Workspace | undefined): number {
  return useEntries(workspace).entries.needs.length;
}

/** The chosen entry: the one picked, or the tab's first. */
function useChosen(list: Entry[]) {
  const key = chosenStore.use();
  return list.find((entry) => entry.key === key) ?? list[0];
}

/** The side column: the tabs and the items, the chosen one marked. */
export function InboxList({ workspace }: { workspace: Workspace | undefined }) {
  const { entries, now } = useEntries(workspace);
  const tab = tabStore.use();
  const list = entries[tab];
  const chosen = useChosen(list);
  const unread =
    (workspace?.inbox ?? []).some((item) => item.read !== true) ||
    entries.needs.some((entry) => entry.kind === "error");
  const openWork = entries.work.filter((entry) => entry.unread).length;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2 px-2 pt-2 pb-2">
        <div className="flex h-8 items-center gap-2 px-1.5">
          <h2 className="flex-1 text-sm font-semibold">Inbox</h2>
          {!unread ? null : (
            <Hint
              label="Mark all done"
              render={
                <button
                  type="button"
                  aria-label="Mark all done"
                  onClick={() => void markInboxRead()}
                  className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:size-4"
                />
              }
            >
              <CheckCheckIcon />
            </Hint>
          )}
        </div>
        <Segmented
          label="Show"
          className="w-full [&_button]:flex-auto [&_button]:px-1.5 [&_button]:text-xs"
          value={tab}
          options={[
            {
              value: "needs",
              label: `For you${entries.needs.length === 0 ? "" : ` ${entries.needs.length}`}`,
              hint: "What needs you",
            },
            { value: "today", label: "Today", hint: "Done today" },
            { value: "all", label: "All" },
            {
              value: "work",
              label: `Work${openWork === 0 ? "" : ` ${openWork}`}`,
            },
          ]}
          onChange={(next) => {
            tabStore.set(next);
            chosenStore.set(undefined);
          }}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {list.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {tab === "needs"
              ? "Nothing needs you."
              : tab === "today"
                ? "Nothing finished today yet."
                : tab === "work"
                  ? "No work handed out yet."
                  : "Nothing arrived yet."}
          </p>
        ) : (
          <ul className="flex flex-col gap-px">
            {list.map((entry) => (
              <li key={entry.key}>
                <button
                  type="button"
                  aria-current={entry === chosen ? "true" : undefined}
                  onClick={() => chosenStore.set(entry.key)}
                  className="grid w-full grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-2 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=true]:bg-sidebar-accent"
                >
                  <span className="mt-0.5 flex">
                    <EntryIcon entry={entry} />
                  </span>
                  <span
                    className={cn(
                      "truncate text-sm",
                      entry.unread ? "font-medium" : "text-muted-foreground",
                    )}
                  >
                    {entry.title}
                  </span>
                  <span
                    className={cn(
                      "col-start-2 truncate text-xs",
                      entry.kind === "question"
                        ? "text-warning"
                        : entry.kind === "error"
                          ? "text-destructive"
                          : "text-muted-foreground",
                    )}
                  >
                    {entry.from} ·{" "}
                    {entry.work === undefined
                      ? entry.kind
                      : entry.work.state.replaceAll("_", " ")}{" "}
                    · {ago(entry.at, now)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function EntryIcon({ entry }: { entry: Entry }) {
  if (entry.proposal !== undefined)
    return (
      <StatusIcon status={entry.proposal.auto === true ? "done" : "waiting"} />
    );
  if (entry.item !== undefined) return <KindIcon item={entry.item} />;
  if (entry.work !== undefined)
    return <StatusIcon status={WORK_STATUS[entry.work.state]} />;
  return <StatusIcon status={entry.kind === "error" ? "failed" : "waiting"} />;
}

/** The main area: the chosen item, answered in place. */
export function InboxPage({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (conversationId: number) => void;
}) {
  const { entries, now } = useEntries(workspace);
  const tab = tabStore.use();
  const list = entries[tab];
  const chosen = useChosen(list);
  const index = chosen === undefined ? -1 : list.indexOf(chosen);
  const done = (entry: Entry) => {
    if (entry.item !== undefined) void markInboxRead({ ids: [entry.item.id] });
    else if (entry.kind === "error")
      void markInboxRead({ failures: [entry.conversationId] });
    if (entry.work !== undefined && entry.unread)
      void updateWork(entry.work.id, { state: "done" });
    const next = list[index + 1] ?? list[index - 1];
    chosenStore.set(next?.key);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, [contenteditable=true]") ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key === "j" || event.key === "k") {
        const next = list[index + (event.key === "j" ? 1 : -1)];
        if (next !== undefined) chosenStore.set(next.key);
      } else if (event.key === "Enter" && chosen !== undefined)
        onOpen(chosen.conversationId);
      else if (event.key === "e" && chosen !== undefined) done(chosen);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  if (chosen === undefined)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <PageHeader trail={["Inbox"]} />
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>
              {tab === "needs" ? "Nothing needs you" : "Nothing here"}
            </EmptyTitle>
            <EmptyDescription>
              Questions, failures and reports land here, so you answer them in
              one place without opening each thread.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        trail={[chosen.from, chosen.title]}
        actions={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onOpen(chosen.conversationId)}
          >
            <ExternalLinkIcon />
            Open thread
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          {chosen.proposal !== undefined ? (
            <ProposalCard
              key={chosen.key}
              proposal={chosen.proposal}
              now={now}
              onDone={() => done(chosen)}
            />
          ) : chosen.kind === "question" ? (
            <Question
              key={chosen.key}
              entry={chosen}
              now={now}
              onDone={() => done(chosen)}
            />
          ) : (
            <div className="flex flex-col gap-2 rounded-xl bg-card p-4">
              <div className="flex items-center gap-2 text-sm">
                <EntryIcon entry={chosen} />
                <span className="font-medium">{chosen.title}</span>
                <span className="ml-auto text-xs text-muted-foreground">
                  {ago(chosen.at, now)}
                </span>
              </div>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                {chosen.line}
              </p>
              <div className="flex gap-2 pt-1">
                <Button size="sm" onClick={() => onOpen(chosen.conversationId)}>
                  Open thread
                </Button>
                {!chosen.unread ? null : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => done(chosen)}
                  >
                    <CheckIcon />
                    Done
                  </Button>
                )}
              </div>
            </div>
          )}
          <p className="flex flex-wrap items-center gap-3 px-1 text-[11px] text-muted-foreground">
            {chosen.kind === "question" ? (
              <Keys keys={["1", "–", "9"]} label="answer" />
            ) : null}
            <Keys keys={["J", "K"]} label="next and previous" />
            <Keys keys={["E"]} label="done" />
            <Keys keys={["↵"]} label="open thread" />
          </p>
        </div>
      </div>
    </div>
  );
}

/** What a proposal does, in a few words; one Core already made says so. */
function proposalTitle(proposal: Proposal): string {
  const made = proposal.auto === true;
  if (proposal.note.action === "remove") return "Drop a note";
  return made ? "Learned a note" : "Keep a note";
}

/**
 * A proposed change: what it changes and why, approved or rejected here. Approving applies it at once. One Core made
 * already (`auto`) is kept or reverted instead.
 */
function ProposalCard({
  proposal,
  now,
  onDone,
}: {
  proposal: Proposal;
  now: number;
  onDone: () => void;
}) {
  const decide = (decision: "approve" | "reject") =>
    void decideProposal(proposal.id, decision).then(onDone);
  const made = proposal.auto === true;
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-4">
      <div className="flex items-center gap-2 text-sm">
        <StatusIcon status={made ? "done" : "waiting"} />
        <span className="font-medium">{proposalTitle(proposal)}</span>
        <span className="ml-auto text-xs text-muted-foreground">
          {ago(proposal.createdAt, now)}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{proposal.reason}</p>
      <pre className="rounded-lg bg-muted p-3 text-xs whitespace-pre-wrap">
        {`${proposal.note.action === "add" ? "+" : "−"} ${proposal.note.text}`}
      </pre>
      <div className="flex gap-2 pt-1">
        <Button size="sm" onClick={() => decide("approve")}>
          <CheckIcon />
          {made ? "Keep" : "Approve"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => decide("reject")}>
          {made ? <Undo2Icon /> : null}
          {made ? "Revert" : "Reject"}
        </Button>
      </div>
    </div>
  );
}

/** A question waiting in a thread: its options here, answered without leaving the Inbox. */
function Question({
  entry,
  now,
  onDone,
}: {
  entry: Entry;
  now: number;
  onDone: () => void;
}) {
  const conversation = useConversation(
    entry.conversationId,
    "workstation.outbox.inbox",
  );
  const held = entry.question;
  const asks =
    held === undefined
      ? (conversation.live.asks ?? [])
      : [{ callId: held.callId, question: held.question }];
  const saved = new Set(
    (conversation.workspace?.questions ?? []).flatMap((item) =>
      item.conversationId === entry.conversationId && item.state === "saved"
        ? [item.callId]
        : [],
    ),
  );
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-5 shadow-sm">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{entry.from}</span>
        <span className="truncate">for {entry.title}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 rounded-md bg-warning/12 px-2 py-0.5 text-warning">
          <StatusIcon status="waiting" dot />
          Needs you · {ago(entry.at, now)}
        </span>
      </div>
      {asks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {conversation.status === "connecting"
            ? "Reading the question…"
            : entry.line}
        </p>
      ) : (
        asks.map((ask) => (
          <AskCard
            plain
            key={ask.callId}
            question={ask.question}
            onAnswer={async (answer) => {
              const problem =
                held === undefined
                  ? await conversation.answer(ask.callId, answer)
                  : await workspaceApi.answerQuestion(
                      held.conversationId,
                      held.callId,
                      answer,
                    );
              if (problem === undefined) onDone();
              return problem;
            }}
            saved={
              held === undefined
                ? saved.has(ask.callId)
                : held.state === "saved"
            }
            onSave={(next) =>
              void workspaceApi.saveQuestion(
                entry.conversationId,
                ask.callId,
                next,
              )
            }
          />
        ))
      )}
    </div>
  );
}

function Keys({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="flex items-center gap-1">
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
      <span className="ml-0.5">{label}</span>
    </span>
  );
}
