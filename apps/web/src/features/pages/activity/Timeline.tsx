// Everything agents did, day by day.

import type { ActivityEvent, Workspace } from "@workstation/protocol";
import {
  Button,
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  ErrorLine,
  IconButton,
  StatusIcon,
} from "@workstation/ui";
import {
  ActivityIcon,
  ArrowRightLeftIcon,
  ChartGanttIcon,
  CircleXIcon,
  MemoryStickIcon,
  PowerIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { shortCount } from "@/components/UsageChip.tsx";
import { useStudioJobs } from "@/features/apps/studios/runtime.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { elapsed } from "@/state/conversations/run-state.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { askedTrace } from "@/state/window/trace.ts";
import { placeOf } from "@/state/workspace/workspace.ts";

export const REPORT_KIND: Record<string, string> = {
  storage_failed: "Storage failed",
  task_faulted: "A task failed",
  task_interrupted: "A task kept crashing",
  migration_failed: "A task could not be upgraded",
  task_outdated: "A task's code is gone",
  task_error: "A task reported an error",
  extension_error: "A tool or hook failed",
  host_error: "Core failed",
  listener_error: "A listener failed",
};

export const time = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

/** "Today", "Yesterday" or the date. */
export function dayName(at: number, now: number): string {
  const day = (value: number) => new Date(value).toDateString();
  if (day(at) === day(now)) return "Today";
  if (day(at) === day(now - 24 * 60 * 60 * 1000)) return "Yesterday";
  return new Date(at).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** The newest events, read again when a conversation or a studio's job starts or stops working, and every half minute. */
function useEvents(workspace: Workspace | undefined) {
  const jobs = useStudioJobs();
  const busy = [
    ...(workspace?.conversations ?? []).flatMap((item) =>
      item.busy ? [item.id] : [],
    ),
    ...jobs.flatMap((studio) =>
      studio.jobs.map((job) => `${studio.id} ${job.id}`),
    ),
  ].join();
  const { value, failed, reload } = useFetched<{ events: ActivityEvent[] }>(
    "/api/activity?count=500",
    30_000,
  );
  // Read again at a change of what is working, and a moment later: Core writes an answer down a moment after it ends.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of what is working is the reason
  useEffect(() => {
    reload();
    const soon = setTimeout(reload, 1500);
    return () => clearTimeout(soon);
  }, [busy, reload]);
  return {
    events: value?.events,
    problem: failed ? "Core did not answer with its activity." : undefined,
  };
}

/** How many events show before "Show more". */
const FIRST = 60;

export function Timeline({
  workspace,
  failed,
  onOpen,
}: {
  workspace: Workspace | undefined;
  /** Only the answers that failed. */
  failed: boolean;
  onOpen: (id: number) => void;
}) {
  const now = useNow(60_000);
  const { events, problem } = useEvents(workspace);
  const [shown, setShown] = useState(FIRST);
  if (problem !== undefined)
    return <ErrorLine className="text-sm">{problem}</ErrorLine>;
  if (events === undefined)
    return <p className="text-sm text-muted-foreground">Reading…</p>;
  const list = failed
    ? events.filter((event) => event.outcome === "failed")
    : events;
  // Core's own errors above it: something did fail.
  if (list.length === 0 && failed && workspace?.reports?.length) return null;
  if (list.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            {failed ? <CircleXIcon /> : <ActivityIcon />}
          </EmptyMedia>
          <EmptyTitle>
            {failed ? "Nothing failed" : "Nothing happened yet"}
          </EmptyTitle>
          <EmptyDescription>
            {failed
              ? "Answers that end in an error are listed here, with the reason."
              : "Every answer your agents finish is listed here."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  const days = new Map<string, ActivityEvent[]>();
  for (const event of list.slice(0, shown)) {
    const day = dayName(event.at, now);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return (
    <>
      {[...days].map(([day, of]) => (
        <section key={day} aria-label={day} className="flex flex-col gap-1">
          <h3 className="px-2 text-xs font-semibold text-foreground/80">
            {day}
          </h3>
          <ul className="flex flex-col">
            {of.map((event) => (
              <li key={event.id}>
                <Row event={event} workspace={workspace} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {list.length > shown ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-center"
          onClick={() => setShown(shown + 100)}
        >
          Show more
        </Button>
      ) : null}
    </>
  );
}

const ICON = "size-4 shrink-0 text-muted-foreground";

function Row({
  event,
  workspace,
  onOpen,
}: {
  event: ActivityEvent;
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const { conversationId: id, kind } = event;
  const info = workspace?.conversations.find((item) => item.id === id);
  const facts = [
    id === undefined
      ? undefined
      : info === undefined
        ? "deleted"
        : placeOf(workspace, id).project?.name,
    event.ms === undefined || (kind !== "answer" && kind !== "job")
      ? undefined
      : elapsed(event.ms),
    event.tokens ? `${shortCount(event.tokens)} tokens` : undefined,
    kind === "answer" ? event.model?.split("/").slice(1).join("/") : undefined,
  ].filter(Boolean);
  const body = (
    <>
      <span className="mt-0.5 flex">
        {kind === "switch" ? (
          <ArrowRightLeftIcon className={ICON} />
        ) : kind === "started" ? (
          <PowerIcon className={ICON} />
        ) : kind === "memory" ? (
          <MemoryStickIcon className={ICON} />
        ) : (
          <StatusIcon
            status={
              event.outcome === "failed"
                ? "failed"
                : event.outcome === "stopped"
                  ? "stopped"
                  : "done"
            }
          />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="min-w-0 flex-1 truncate text-sm">
            {kind === "started"
              ? "Workstation started"
              : kind === "switch"
                ? `Work moved from ${event.title} to ${event.model}`
                : (info?.title ?? event.title)}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {/* A narrow window has room for the title or these, not both. */}
            {facts.length === 0 ? null : (
              <span className="hidden sm:inline">{facts.join(" · ")} · </span>
            )}
            {time(event.at)}
          </span>
        </span>
        {event.text === undefined ? null : (
          <span
            className={cn(
              "truncate text-xs",
              event.outcome === "failed"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {kind === "switch" ? `It was ${event.text}` : event.text}
          </span>
        )}
      </span>
    </>
  );
  const className = "flex w-full items-start gap-2.5 rounded-lg px-2 py-2";
  return id === undefined || info === undefined ? (
    <div className={className}>{body}</div>
  ) : (
    <div className="group/row flex items-center rounded-lg hover:bg-accent">
      <button
        type="button"
        onClick={() => onOpen(id)}
        {...threadButton(id)}
        className={cn(
          className,
          "min-w-0 flex-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        {body}
      </button>
      {kind !== "answer" ? null : (
        <IconButton
          className="mr-1 text-muted-foreground"
          label="Steps, times and tokens"
          onClick={() => askedTrace.set({ conversationId: id, at: event.at })}
        >
          <ChartGanttIcon />
        </IconButton>
      )}
    </div>
  );
}
