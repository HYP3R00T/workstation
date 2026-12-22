// What a project's threads finished lately.

import type { Schedule, Workspace } from "@workstation/protocol";
import {
  Button,
  cn,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  STATUS,
  type Status,
  StatusIcon,
} from "@workstation/ui";
import { MessageSquareIcon, SquarePenIcon } from "lucide-react";
import { ago } from "@/lib/ago.ts";
import { Block } from "./Block.tsx";
import type { Board } from "./board.ts";
import { usePreviews } from "./ProjectBoard.tsx";

const RESULTS = 5;

/** The newest finished conversations, unread first in green, each with the start of its last answer. */
export function LatestResults({
  board,
  now,
  onOpen,
  onNew,
}: {
  board: Board;
  now: number;
  onOpen: (id: number) => void;
  onNew: (() => void) | undefined;
}) {
  const recent = [...board.new, ...board.done]
    .filter((card) => card.conversation.coordinatorOf === undefined)
    .sort((a, b) => b.conversation.updatedAt - a.conversation.updatedAt)
    .slice(0, RESULTS);
  const answers = usePreviews(recent);
  return (
    <Block
      title="Latest results"
      description="The latest conversations to finish, with the start of their answer."
    >
      {recent.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <MessageSquareIcon />
            </EmptyMedia>
            <EmptyTitle>No results yet</EmptyTitle>
            <EmptyDescription>
              Conversations that finish show here, with the start of their
              answer.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {onNew === undefined ? undefined : (
              <Button variant="secondary" size="sm" onClick={onNew}>
                <SquarePenIcon />
                New conversation
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {recent.map((card) => {
            const item = card.conversation;
            const status: Status =
              card.state.kind === "unread"
                ? "new"
                : card.stopped
                  ? "stopped"
                  : "done";
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpen(item.id)}
                  className="flex w-full items-start gap-2.5 rounded-lg bg-background/70 px-3 py-2 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <StatusIcon
                    status={status}
                    label={STATUS[status].label}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-start gap-2">
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate",
                          status === "new" ? "font-semibold" : "font-medium",
                        )}
                      >
                        {item.title}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {ago(item.updatedAt, now)}
                      </span>
                    </span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {card.stopped
                        ? "Stopped without an answer."
                        : (answers.get(item.id) ?? "…")}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Block>
  );
}

/** Whether a schedule sends to this project: to one of its conversations, or a new one in one of its sections. */
export function inProject(
  schedule: Schedule,
  workspace: Workspace,
  sections: ReadonlySet<string>,
): boolean {
  if (schedule.where.kind === "fresh")
    return (
      schedule.where.sectionId !== undefined &&
      sections.has(schedule.where.sectionId)
    );
  const id = schedule.where.conversationId;
  const sectionId = workspace.conversations.find(
    (item) => item.id === id,
  )?.sectionId;
  return sectionId !== undefined && sections.has(sectionId);
}
