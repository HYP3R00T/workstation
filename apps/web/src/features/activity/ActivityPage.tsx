// Activity: what this machine is doing. Resources lists the live work by who owns it (each thread's answer, tool calls
// and subagents) with Stop, beside the machine's load; Errors are the failures Core handled without failing a call.
// What agents spent is Usage, its own space beside this one.
import type { TaskInfo, Workspace } from "@workstation/protocol";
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
  BrushCleaningIcon,
  CpuIcon,
  SquareIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { elapsed } from "@/features/conversations/run-state.ts";
import { placeOf } from "@/features/conversations/workspace.ts";
import { gigabytes, useMachine } from "@/features/machines/use-machine.ts";
import { useNow } from "@/features/projects/ProjectPage.tsx";
import { useStudios } from "@/features/studios/runtime.ts";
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

type Tab = "resources" | "errors";
const TAB_KEY = "workstation.activity.tab";

const tabStore = createStore<Tab>(
  (() => {
    const stored = localStorage.getItem(TAB_KEY);
    return stored === "errors" ? stored : "resources";
  })(),
);
const setTab = (next: Tab) => {
  tabStore.set(next);
  localStorage.setItem(TAB_KEY, next);
};
const TITLES: Record<Tab, string> = {
  resources: "Resources",
  errors: "Errors",
};

/** The side column: the two pages, then this computer's load. */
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
        {item("resources", <CpuIcon />)}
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
          {tab === "resources" ? (
            <Resources workspace={workspace} onOpen={onOpen} />
          ) : (
            <Errors workspace={workspace} onOpen={onOpen} />
          )}
        </div>
      </div>
    </div>
  );
}

function Resources({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const machine = useMachine();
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
  const studios = useStudios();
  const awake = Object.keys(studios.loaded).length;
  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="Summary"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <Fact
          label="Threads working"
          value={String(groups.length)}
          note={`${tasks.length} task${tasks.length === 1 ? "" : "s"} running`}
        />
        <Fact
          label="Studios awake"
          value={String(awake)}
          note={`${studios.list?.studios.length ?? 0} installed`}
        />
        <Fact
          label="CPU"
          value={machine === undefined ? "…" : `${machine.cpu}%`}
          note="one-minute load"
          warn={(machine?.cpu ?? 0) >= 85}
        />
        <Fact
          label="Memory"
          value={machine === undefined ? "…" : gigabytes(machine.memoryUsed)}
          note={
            machine === undefined ? "" : `of ${gigabytes(machine.memoryTotal)}`
          }
          warn={
            machine !== undefined &&
            machine.memoryUsed / machine.memoryTotal >= 0.85
          }
        />
      </section>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      {groups.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ActivityIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing running</EmptyTitle>
            <EmptyDescription>
              Answers, tool calls, subagents and reminders show here while they
              run, each with Stop.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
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
      )}
    </div>
  );
}

function Fact({
  label: name,
  value,
  note,
  warn = false,
}: {
  label: string;
  value: string;
  note: string;
  warn?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-card p-3.5">
      <span className="text-xs text-muted-foreground">{name}</span>
      <span
        className={cn(
          "text-xl font-semibold tabular-nums",
          warn && "text-warning",
        )}
      >
        {value}
      </span>
      <span className="truncate text-xs text-muted-foreground">{note}</span>
    </div>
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
