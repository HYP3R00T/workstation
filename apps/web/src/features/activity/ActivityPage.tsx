// Activity: what the agents do and did. What runs now is on top, each piece with Stop; under it, by day, every answer
// that ended (how it went, how long, what it spent), work moving to another subscription, and Workstation starting.
// Failed keeps only what went wrong; Errors are the failures Core handled without failing an answer. What agents spent
// is Usage, its own space beside this one.
import type { ActivityEvent, TaskInfo, Workspace } from "@workstation/protocol";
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
  PageHeader,
  StatusIcon,
} from "@workstation/ui";
import {
  ActivityIcon,
  ArrowRightLeftIcon,
  BrushCleaningIcon,
  CircleXIcon,
  PowerIcon,
  SquareIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { shortCount } from "@/features/chat/UsageChip.tsx";
import { elapsed } from "@/features/conversations/run-state.ts";
import { placeOf } from "@/features/conversations/workspace.ts";
import { gigabytes, useMachine } from "@/features/machines/use-machine.ts";
import { useNow } from "@/features/projects/ProjectPage.tsx";
import { label, state } from "@/features/tasks/task-text.ts";
import { call } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

const REPORT_KIND: Record<string, string> = {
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

type Tab = "all" | "failed" | "errors";
const TAB_KEY = "workstation.activity.tab";

const tabStore = createStore<Tab>(
  (() => {
    const stored = localStorage.getItem(TAB_KEY);
    return stored === "errors" || stored === "failed" ? stored : "all";
  })(),
);
const setTab = (next: Tab) => {
  tabStore.set(next);
  localStorage.setItem(TAB_KEY, next);
};
const TITLES: Record<Tab, string> = {
  all: "Everything",
  failed: "Failed",
  errors: "Errors",
};

/** The side column: the pages, then this computer's load. */
export function ActivityList({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const tab = tabStore.use();
  const machine = useMachine();
  const reports = workspace?.reports?.length ?? 0;
  const item = (value: Tab, icon: ReactNode, count?: number) => (
    <li>
      <button
        type="button"
        aria-current={tab === value ? "page" : undefined}
        onClick={() => setTab(value)}
        className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-sm outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent [&_svg]:size-4 [&_svg]:text-muted-foreground"
      >
        {icon}
        <span className="flex-1">{TITLES[value]}</span>
        {count === undefined || count === 0 ? null : (
          <span className="rounded-md bg-destructive/15 px-1.5 text-xs text-destructive tabular-nums">
            {count}
          </span>
        )}
      </button>
    </li>
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-4 px-2 pt-2">
      <div className="flex h-8 items-center gap-2 px-1.5">
        <ActivityIcon className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Activity</h2>
      </div>
      <ul className="flex flex-col gap-px">
        {item("all", <ActivityIcon />)}
        {item("failed", <CircleXIcon />)}
        {item("errors", <TriangleAlertIcon />, reports)}
      </ul>
      <section aria-label="This computer" className="flex flex-col gap-3 px-2">
        <h3 className="text-xs text-muted-foreground">
          {machine?.hostname ?? "This computer"}
        </h3>
        <Meter
          label="CPU"
          value={machine === undefined ? undefined : machine.cpu / 100}
          text={machine === undefined ? "…" : `${machine.cpu}%`}
        />
        <Meter
          label="Memory"
          value={
            machine === undefined
              ? undefined
              : machine.memoryUsed / machine.memoryTotal
          }
          text={
            machine === undefined
              ? "…"
              : `${gigabytes(machine.memoryUsed)} of ${gigabytes(machine.memoryTotal)}`
          }
        />
        {machine?.diskTotal === undefined ||
        machine.diskUsed === undefined ? null : (
          <Meter
            label="Disk"
            value={machine.diskUsed / machine.diskTotal}
            text={`${Math.round((machine.diskUsed / machine.diskTotal) * 100)}%`}
          />
        )}
      </section>
    </div>
  );
}

function Meter({
  label: name,
  value,
  text,
}: {
  label: string;
  value: number | undefined;
  text: string;
}) {
  return (
    <div className="flex flex-col gap-1 text-xs">
      <div className="flex items-baseline justify-between">
        <span>{name}</span>
        <span className="text-muted-foreground tabular-nums">{text}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full bg-foreground/60 transition-[width]",
            (value ?? 0) >= 0.85 && "bg-warning",
          )}
          style={{ width: `${Math.round((value ?? 0) * 100)}%` }}
        />
      </div>
    </div>
  );
}

export function ActivityPage({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const tab = tabStore.use();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader trail={["Activity", TITLES[tab]]} />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
          {tab === "errors" ? (
            <Errors workspace={workspace} onOpen={onOpen} />
          ) : (
            <>
              {tab === "all" ? (
                <Running workspace={workspace} onOpen={onOpen} />
              ) : null}
              <Timeline
                key={tab}
                workspace={workspace}
                failed={tab === "failed"}
                onOpen={onOpen}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const time = (at: number) =>
  new Date(at).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });

/** "Today", "Yesterday" or the date. */
function dayName(at: number, now: number): string {
  const day = (value: number) => new Date(value).toDateString();
  if (day(at) === day(now)) return "Today";
  if (day(at) === day(now - 24 * 60 * 60 * 1000)) return "Yesterday";
  return new Date(at).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** The newest events, read again when a conversation starts or stops working, and every half minute. */
function useEvents(workspace: Workspace | undefined) {
  const [events, setEvents] = useState<ActivityEvent[]>();
  const [problem, setProblem] = useState<string>();
  const busy = (workspace?.conversations ?? [])
    .flatMap((item) => (item.busy ? [item.id] : []))
    .join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of what is working is the reason
  useEffect(() => {
    const read = async () => {
      const response = await fetch("/api/activity?count=500").catch(
        () => undefined,
      );
      if (response?.ok !== true)
        return setProblem("Core did not answer with its activity.");
      setProblem(undefined);
      setEvents(
        ((await response.json()) as { events: ActivityEvent[] }).events,
      );
    };
    void read();
    // Core writes an answer down a moment after it ends.
    const soon = setTimeout(() => void read(), 1500);
    const timer = setInterval(() => void read(), 30_000);
    return () => {
      clearTimeout(soon);
      clearInterval(timer);
    };
  }, [busy]);
  return { events, problem };
}

/** How many events show before "Show more". */
const FIRST = 60;

function Timeline({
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
    event.ms === undefined || kind !== "answer" ? undefined : elapsed(event.ms),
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
    <button
      type="button"
      onClick={() => onOpen(id)}
      className={cn(
        className,
        "text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      {body}
    </button>
  );
}

/** What runs now, by the thread that owns it, each piece with Stop. */
function Running({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const now = useNow(1000);
  const [problem, setProblem] = useState<string>();
  const tasks = workspace?.tasks ?? [];
  // Each thread's work together, the thread named once; the longest running first.
  const owners = new Map<number, TaskInfo[]>();
  for (const task of tasks) {
    const list = owners.get(task.conversationId) ?? [];
    list.push(task);
    owners.set(task.conversationId, list);
  }
  const groups = [...owners.entries()].sort(
    (a, b) =>
      Math.min(...a[1].map((task) => task.since ?? now)) -
      Math.min(...b[1].map((task) => task.since ?? now)),
  );
  const stop = (id: number) =>
    void call("POST", `/api/tasks/${id}/stop`).then(setProblem);
  if (groups.length === 0) return null;
  return (
    <section aria-label="Running now" className="flex flex-col gap-2">
      <h3 className="px-2 text-xs font-semibold text-foreground/80">
        Running now
      </h3>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      <ul className="flex flex-col gap-3">
        {groups.map(([conversationId, list]) => {
          const info = workspace?.conversations.find(
            (item) => item.id === conversationId,
          );
          const project = placeOf(workspace, conversationId).project;
          return (
            <li key={conversationId} className="rounded-xl bg-card p-3">
              <button
                type="button"
                onClick={() => onOpen(conversationId)}
                className="flex w-full items-center gap-2 rounded-md px-1 text-left text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                <StatusIcon status="working" />
                <span className="min-w-0 flex-1 truncate">
                  {conversationId === workspace?.coordinator
                    ? workspace.profile.name
                    : (info?.title ?? `Conversation ${conversationId}`)}
                </span>
                <span className="shrink-0 text-xs font-normal text-muted-foreground">
                  {project?.name ?? "Loose"}
                </span>
              </button>
              <ul className="mt-2 flex flex-col">
                {list.map((task) => (
                  <li
                    key={task.id}
                    className="flex items-center gap-2 py-1 pl-6 text-sm"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {label(task)}
                      {task.phase === undefined ? "" : ` · ${task.phase}`}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {state(task)}
                      {task.since === undefined
                        ? ""
                        : ` · ${elapsed(now - task.since)}`}
                    </span>
                    <IconButton
                      label={`Stop ${label(task)}`}
                      disabled={task.stopping}
                      onClick={() => stop(task.id)}
                    >
                      <SquareIcon />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Errors({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const reports = workspace?.reports ?? [];
  const [problem, setProblem] = useState<string>();
  if (reports.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TriangleAlertIcon />
          </EmptyMedia>
          <EmptyTitle>No errors</EmptyTitle>
          <EmptyDescription>
            When Core handles a failure without failing a call, such as a hook
            that threw, it shows here.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void call("DELETE", "/api/reports").then(setProblem)}
        >
          <BrushCleaningIcon />
          Clear
        </Button>
      </div>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      <ul className="flex flex-col gap-1">
        {reports.map((report) => (
          <li
            key={report.id}
            className="rounded-lg bg-muted/40 px-3 py-2 text-sm"
          >
            <div className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 font-medium">
                {REPORT_KIND[report.kind] ?? report.kind}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {new Date(report.at).toLocaleString()}
              </span>
            </div>
            <p className="mt-0.5 text-xs break-words text-muted-foreground">
              {report.message}
            </p>
            {report.conversationId === undefined ? null : (
              <button
                type="button"
                className="mt-1 text-xs text-foreground underline-offset-2 hover:underline"
                onClick={() => onOpen(report.conversationId as number)}
              >
                Open the conversation
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
