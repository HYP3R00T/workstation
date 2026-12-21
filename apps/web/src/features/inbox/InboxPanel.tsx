// The owner's inbox, in the secondary sidebar: what arrived without being asked for, newest first. A worker's report
// and a schedule's run each land in a conversation; choosing one opens it there and marks it read.

import type { InboxItem, Workspace } from "@workstation/protocol";
import {
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  IconButton,
} from "@workstation/ui";
import {
  BotIcon,
  CheckCheckIcon,
  CircleXIcon,
  ClockIcon,
  InboxIcon,
  LayoutGridIcon,
  MessageCircleQuestionIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { ago } from "@/features/projects/ProjectBoard.tsx";
import { markInboxRead } from "./inbox.ts";

export function KindIcon({ item }: { item: InboxItem }) {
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

export const SAYS: Record<string, string> = {
  answered: "reported back",
  questions: "has questions",
  stopped: "stopped without finishing",
};

export function InboxPanel({
  workspace,
  selectedId,
  onOpen,
}: {
  workspace: Workspace | undefined;
  selectedId: number | undefined;
  onOpen: (conversationId: number) => void;
}) {
  const items = workspace?.inbox ?? [];
  const unread = items.filter((item) => item.read !== true).length;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const where = (id: number) =>
    workspace?.conversations.find((item) => item.id === id)?.title;
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 pr-1.5 pl-3">
        <span className="flex-1 text-xs font-medium text-muted-foreground">
          {unread === 0 ? "Inbox" : `Inbox · ${unread} unread`}
        </span>
        {unread === 0 ? null : (
          <IconButton
            label="Mark all read"
            onClick={() => void markInboxRead()}
          >
            <CheckCheckIcon />
          </IconButton>
        )}
      </div>
      {items.length === 0 ? (
        <Empty className="pb-24">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing here yet</EmptyTitle>
            <EmptyDescription>
              Reports from workers and the runs of your schedules show up here
              as they arrive.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1.5 pb-3">
          {items.map((item) => {
            const isUnread = item.read !== true;
            const place = where(item.conversationId);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={
                    selectedId === item.conversationId ? "true" : undefined
                  }
                  onClick={() => {
                    if (isUnread) void markInboxRead([item.id]);
                    onOpen(item.conversationId);
                  }}
                  className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-0.5 rounded-md px-2 py-2 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=true]:bg-sidebar-accent"
                >
                  <span className="mt-0.5">
                    <KindIcon item={item} />
                  </span>
                  <span
                    className={cn(
                      "truncate text-sm",
                      isUnread ? "font-medium" : "text-muted-foreground",
                    )}
                  >
                    {item.title}
                  </span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                    {ago(item.at, now)}
                    {isUnread ? (
                      <span
                        role="img"
                        aria-label="Unread"
                        className="size-1.5 rounded-full bg-primary"
                      />
                    ) : null}
                  </span>
                  <span className="col-start-2 col-end-4 line-clamp-2 text-xs text-muted-foreground">
                    {item.kind === "worker_report" && item.outcome !== undefined
                      ? `${SAYS[item.outcome]}${place === undefined ? "" : ` to ${place}`}: `
                      : item.kind === "schedule"
                        ? `ran${place === undefined ? "" : ` in ${place}`}: `
                        : ""}
                    {item.text}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
