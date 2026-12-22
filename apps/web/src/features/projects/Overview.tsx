// A project's overview: its status note, what needs the owner, and the counts.

import type { Workspace } from "@workstation/protocol";
import {
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  STATUS,
  StatusIcon,
} from "@workstation/ui";
import { CircleCheckIcon } from "lucide-react";
import { ago } from "@/lib/ago.ts";
import { openProjectPage } from "@/state/project-page.ts";
import { Block } from "./Block.tsx";
import { type Board, COLUMNS } from "./board.ts";
import { LatestResults } from "./LatestResults.tsx";
import { BoardCard, usePreviews } from "./ProjectBoard.tsx";
import { ComingUp, Repositories } from "./Repositories.tsx";

export function Overview({
  workspace,
  projectId,
  board,
  now,
  onOpen,
  onNew,
}: {
  workspace: Workspace;
  projectId: string;
  board: Board;
  now: number;
  onOpen: (id: number) => void;
  onNew: (() => void) | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <StatusNote
        status={
          workspace.projects.find((item) => item.id === projectId)?.status
        }
        now={now}
      />
      <Counts projectId={projectId} board={board} />
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <NeedsYou board={board} now={now} onOpen={onOpen} />
        <LatestResults board={board} now={now} onOpen={onOpen} onNew={onNew} />
        <Repositories projectId={projectId} now={now} />
        <ComingUp workspace={workspace} projectId={projectId} now={now} />
      </div>
    </div>
  );
}

/** The coordinator's note of where the project stands, rewritten as work finishes. */
function StatusNote({
  status,
  now,
}: {
  status: { text: string; at: number } | undefined;
  now: number;
}) {
  return (
    <Block
      title="Status"
      description="The coordinator's note of what is done, in progress and blocked."
      aside={
        status === undefined ? undefined : (
          <span className="shrink-0 text-xs text-muted-foreground">
            {ago(status.at, now)}
          </span>
        )
      }
    >
      {status === undefined ? (
        <p className="text-sm text-muted-foreground">
          Nothing yet. The coordinator writes it as its workers finish.
        </p>
      ) : (
        <p className="text-sm whitespace-pre-wrap break-words">{status.text}</p>
      )}
    </Block>
  );
}

/** One tile for each state that may want a look, in its colour; each opens the Board. */
function Counts({ projectId, board }: { projectId: string; board: Board }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {COLUMNS.filter((column) => column.id !== "done").map((column) => {
        const count = board[column.id].length;
        return (
          <button
            key={column.id}
            type="button"
            onClick={() => openProjectPage(projectId, "board")}
            aria-label={`${count} ${column.title}. Open the Board.`}
            className={cn(
              "flex flex-col gap-2 rounded-xl px-4 py-3 text-left outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring",
              count === 0 ? "bg-muted/40" : STATUS[column.status].tint,
            )}
          >
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <StatusIcon
                status={column.status}
                label={column.title}
                className={count === 0 ? "animate-none opacity-50" : undefined}
              />
              {column.title}
            </span>
            <span
              className={cn(
                "text-2xl font-semibold tabular-nums",
                count === 0
                  ? "text-muted-foreground"
                  : STATUS[column.status].text,
              )}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** What waits on you: questions to answer and failures to retry. */
export function NeedsYou({
  board,
  now,
  onOpen,
}: {
  board: Board;
  now: number;
  onOpen: (id: number) => void;
}) {
  const cards = [...board.waiting, ...board.failed];
  const previews = usePreviews(board.waiting);
  return (
    <Block
      title="Needs you"
      description="Questions to answer and work that failed."
    >
      {cards.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <CircleCheckIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing needs you</EmptyTitle>
            <EmptyDescription>
              No questions are waiting and nothing failed.
            </EmptyDescription>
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
    </Block>
  );
}
