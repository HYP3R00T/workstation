// A project's board: its conversations in four columns by what each is doing now (working, waiting on you, needs a
// look, quiet), moving as the work changes. A card opens its conversation.
import type { Workspace } from "@workstation/protocol";
import { cn, PageHeader, PageShell } from "@workstation/ui";
import { SquareIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { RunStateIcon } from "@/features/conversations/RunStateMark.tsx";
import { useUnreadSet } from "@/features/conversations/run-state.ts";
import { boardOf, type Card, COLUMNS } from "./board.ts";

/** How long ago, in the one largest unit: "now", "5m", "2h", "3d". */
function ago(at: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

export function ProjectBoard({
  workspace,
  projectId,
  onOpen,
}: {
  workspace: Workspace | undefined;
  projectId: string;
  onOpen: (id: number) => void;
}) {
  const unread = useUnreadSet();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const project = workspace?.projects.find((item) => item.id === projectId);
  if (workspace === undefined || project === undefined)
    return (
      <PageShell width="wide" header={<PageHeader title="Board" />}>
        <p className="text-sm text-muted-foreground">This project is gone.</p>
      </PageShell>
    );
  const board = boardOf(workspace, projectId, unread);
  return (
    <PageShell
      width="wide"
      header={
        <PageHeader
          icon={<ProjectIcon icon={project.icon} color={project.color} />}
          title={`${project.name} board`}
        />
      }
    >
      <p className="text-sm text-muted-foreground">
        Every conversation in this project, by what it is doing now. Cards move
        as the work changes; open one to see it.
      </p>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((column) => {
          const cards = board[column.id];
          return (
            <section
              key={column.id}
              aria-label={column.title}
              className="flex min-w-0 flex-col gap-2 rounded-xl bg-muted/40 p-2"
            >
              <h2 className="flex items-center gap-2 px-1.5 pt-1 text-sm font-medium">
                <span className="flex-1">{column.title}</span>
                <span className="text-xs font-normal text-muted-foreground tabular-nums">
                  {cards.length}
                </span>
              </h2>
              {cards.length === 0 ? (
                <p className="px-1.5 pb-2 text-xs text-muted-foreground">
                  {column.empty}
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {cards.map((card) => (
                    <li key={card.conversation.id}>
                      <BoardCard
                        card={card}
                        now={now}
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
    </PageShell>
  );
}

function BoardCard({
  card,
  now,
  onOpen,
}: {
  card: Card;
  now: number;
  onOpen: () => void;
}) {
  const details = [
    card.section,
    card.from === undefined ? undefined : `from ${card.from}`,
  ].filter((item) => item !== undefined);
  const idle = card.state.kind === "idle";
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full flex-col gap-1 rounded-lg bg-background/70 px-3 py-2 text-left text-sm outline-none",
        "hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <span className="flex items-start gap-2">
        <span className="line-clamp-2 min-w-0 flex-1">
          {card.conversation.title}
        </span>
        <span className="mt-0.5 flex shrink-0 items-center text-xs text-muted-foreground tabular-nums">
          {idle && card.stopped ? (
            <SquareIcon
              role="img"
              aria-label="Stopped"
              className="mx-0.5 size-3 fill-current"
            />
          ) : idle ? (
            ago(card.conversation.updatedAt, now)
          ) : (
            <RunStateIcon state={card.state} />
          )}
        </span>
      </span>
      {details.length === 0 ? null : (
        <span className="truncate text-xs text-muted-foreground">
          {details.join(" · ")}
        </span>
      )}
    </button>
  );
}
