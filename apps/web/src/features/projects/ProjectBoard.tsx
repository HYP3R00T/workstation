// A project's board: its conversations in five columns by what each is doing now (working, waiting on you, failed, a
// new result, done), each in its state's colour, moving as the work changes. A card opens its conversation; a waiting
// one offers Answer, and a failed one Retry, or Done to leave it. Empty columns stay narrow so the busy ones get the room.
import type { Page } from "@workstation/protocol";
import {
  Button,
  cn,
  Empty,
  EmptyHeader,
  EmptyTitle,
  STATUS,
  StatusIcon,
} from "@workstation/ui";
import { RotateCwIcon, SquareIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  failureText,
  RunStateIcon,
  RunStateTimer,
} from "@/features/conversations/RunStateMark.tsx";
import { markInboxRead } from "@/features/inbox/inbox.ts";
import {
  type Board,
  type Card,
  COLUMNS,
  lastAnswer,
  lastQuestion,
} from "./board.ts";

/** How long ago, in the one largest unit: "now", "5m", "2h", "3d". */
export function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

/** The board's five columns for one project. */
export function ProjectBoard({
  board,
  now,
  onOpen,
}: {
  board: Board;
  now: number;
  onOpen: (id: number) => void;
}) {
  const previews = usePreviews([...board.waiting, ...board.new]);
  return (
    <div
      className="grid min-w-0 items-start gap-3 overflow-x-auto pb-1"
      // One row: an empty column takes a narrow share, a busy one a wide share.
      style={{
        gridTemplateColumns: COLUMNS.map((column) =>
          board[column.id].length === 0
            ? "minmax(8.5rem, 2fr)"
            : "minmax(13rem, 5fr)",
        ).join(" "),
      }}
    >
      {COLUMNS.map((column) => {
        const cards = board[column.id];
        const empty = cards.length === 0;
        return (
          <section
            key={column.id}
            aria-label={column.title}
            className="flex min-w-0 flex-col gap-2 rounded-xl bg-muted/40 p-2"
          >
            <h2 className="flex items-center gap-2 px-1.5 pt-1 text-sm font-medium">
              <StatusIcon status={column.status} label={column.title} />
              <span className="min-w-0 flex-1 leading-tight">
                {column.title}
              </span>
              <span
                className={cn(
                  "grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-medium tabular-nums",
                  empty
                    ? "bg-muted text-muted-foreground"
                    : STATUS[column.status].solid,
                )}
              >
                {cards.length}
              </span>
            </h2>
            {empty ? (
              <Empty className="flex-none px-2 py-4">
                <EmptyHeader>
                  <EmptyTitle className="font-normal text-muted-foreground">
                    {column.empty}
                  </EmptyTitle>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {cards.map((card) => (
                  <li key={card.conversation.id}>
                    <BoardCard
                      card={card}
                      now={now}
                      preview={previews.get(card.conversation.id)}
                      onOpen={() => onOpen(card.conversation.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * For waiting cards their question, and for new results the start of their answer, read from each conversation's
 * newest messages. Read again when a card's conversation changes.
 */
export function usePreviews(cards: readonly Card[]): Map<number, string> {
  const key = cards
    .map(
      (card) =>
        `${card.conversation.id}:${card.conversation.updatedAt}:${card.state.kind}`,
    )
    .join(",");
  const [found, setFound] = useState<Map<number, string>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the cards and their last change
  useEffect(() => {
    let current = true;
    void Promise.all(
      cards.map(async (card) => {
        const response = await fetch(
          `/api/conversations/${card.conversation.id}/messages?limit=8`,
        ).catch(() => undefined);
        if (response === undefined || !response.ok) return undefined;
        const page = (await response.json()) as Page;
        const text =
          card.state.kind === "waiting"
            ? lastQuestion(page.items)
            : lastAnswer(page.items);
        return text === undefined
          ? undefined
          : ([card.conversation.id, text] as const);
      }),
    ).then((entries) => {
      if (current)
        setFound(new Map(entries.filter((entry) => entry !== undefined)));
    });
    return () => {
      current = false;
    };
  }, [key]);
  return found;
}

export function BoardCard({
  card,
  now,
  preview,
  onOpen,
}: {
  card: Card;
  now: number;
  /** A line under the title: the question it waits on, or the start of its answer. */
  preview?: string | undefined;
  onOpen: () => void;
}) {
  const [problem, setProblem] = useState<string>();
  const details = [
    card.section,
    card.from === undefined ? undefined : `from ${card.from}`,
  ].filter((item) => item !== undefined);
  const state = card.state;
  const idle = state.kind === "idle";
  const line =
    state.kind === "failed" ? `Failed: ${failureText(state.reason)}` : preview;
  const retry = () =>
    void fetch(`/api/conversations/${card.conversation.id}/continue`, {
      method: "POST",
    })
      .then((response) =>
        setProblem(
          response.ok ? undefined : `Core answered ${response.status}.`,
        ),
      )
      .catch(() => setProblem("Core did not answer. Is it running?"));
  return (
    <div
      className={cn(
        "group/card relative flex w-full flex-col gap-1 rounded-lg bg-background/70 px-3 py-2 text-sm",
        "hover:bg-accent hover:text-accent-foreground has-[>button:first-child:focus-visible]:ring-2 has-[>button:first-child:focus-visible]:ring-ring",
      )}
    >
      {/* The whole card opens the conversation; its own buttons sit above this one. */}
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Open ${card.conversation.title}`}
        className="absolute inset-0 rounded-lg outline-none"
      />
      <span className="flex items-start gap-2">
        <span className="line-clamp-2 min-w-0 flex-1 font-medium">
          {card.conversation.title}
        </span>
        <span className="mt-0.5 flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums">
          {state.kind === "working" ? (
            <RunStateTimer state={state} />
          ) : idle && card.stopped ? (
            <SquareIcon
              role="img"
              aria-label="Stopped"
              className="mx-0.5 size-3 fill-current"
            />
          ) : idle ? null : (
            <RunStateIcon state={state} />
          )}
          {state.kind === "working"
            ? null
            : ago(card.conversation.updatedAt, now)}
        </span>
      </span>
      {line === undefined ? null : (
        <span
          className={cn(
            "line-clamp-2 text-xs",
            state.kind === "failed"
              ? "text-destructive"
              : "text-muted-foreground",
          )}
        >
          {line}
        </span>
      )}
      {details.length === 0 ? null : (
        <span className="truncate text-xs text-muted-foreground">
          {details.join(" · ")}
        </span>
      )}
      {state.kind === "waiting" || state.kind === "failed" ? (
        <span className="relative z-10 mt-1 flex items-center gap-2">
          {state.kind === "waiting" ? (
            <Button variant="secondary" size="xs" onClick={onOpen}>
              Answer
            </Button>
          ) : (
            <>
              <Button variant="secondary" size="xs" onClick={retry}>
                <RotateCwIcon />
                Retry
              </Button>
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  void markInboxRead({ failures: [card.conversation.id] }).then(
                    setProblem,
                  )
                }
              >
                Done
              </Button>
            </>
          )}
          {problem === undefined ? null : (
            <span role="alert" className="text-xs text-destructive">
              {problem}
            </span>
          )}
        </span>
      ) : null}
    </div>
  );
}
