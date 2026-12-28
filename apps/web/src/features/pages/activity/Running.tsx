// What is under way, on every conversation.

import type { StudioJobInfo, Workspace } from "@workstation/protocol";
import {
  ErrorLine,
  IconButton,
  STATUS,
  type Status,
  StatusIcon,
} from "@workstation/ui";
import { SquareIcon } from "lucide-react";
import { useState } from "react";
import { ThinBar } from "@/components/ThinBar.tsx";
import { useStudioJobs } from "@/features/apps/studios/runtime.ts";
import {
  label,
  stands,
  taskRows,
} from "@/features/conversation/tasks/task-text.ts";
import { call } from "@/lib/api.ts";
import { useNow } from "@/lib/use-now.ts";
import { elapsed } from "@/state/conversations/run-state.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { placeOf } from "@/state/workspace/workspace.ts";
import { type LiveState, liveWork } from "./live-work.ts";

const SECTION: Record<LiveState, { title: string; status: Status }> = {
  waiting: { title: STATUS.waiting.label, status: "waiting" },
  working: { title: "Running now", status: "working" },
  parked: { title: STATUS.parked.label, status: "parked" },
  later: { title: "Set for later", status: "parked" },
};

/** One job of a studio: what it is at, how far, how long. */
function JobRow({
  job,
  now,
  onStop,
}: {
  job: StudioJobInfo;
  now: number;
  onStop: () => void;
}) {
  const { label: name, progress, startedAt, text } = job;
  const facts =
    job.state === "waiting"
      ? (text ?? "Waits its turn")
      : [
          progress === undefined ? undefined : `${Math.floor(progress * 100)}%`,
          startedAt === undefined ? undefined : elapsed(now - startedAt),
        ]
          .filter(Boolean)
          .join(" · ");
  return (
    <li className="flex items-center gap-3 pl-6 text-sm text-muted-foreground">
      <span className="min-w-0 flex-1 truncate">
        <span className="text-foreground">{name}</span>
        {text === undefined ? null : ` ${text}`}
      </span>
      {progress === undefined ? null : (
        <span className="hidden w-24 shrink-0 sm:block">
          <ThinBar share={progress} />
        </span>
      )}
      <span className="shrink-0 text-xs tabular-nums">{facts}</span>
      <IconButton label={`Stop ${name}`} onClick={onStop}>
        <SquareIcon />
      </IconButton>
    </li>
  );
}

/** What is under way, by the thread that owns it, each piece with Stop. */
export function Running({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const now = useNow(1000);
  const [problem, setProblem] = useState<string>();
  const groups = liveWork(workspace, now);
  const studios = useStudioJobs();
  const stop = (id: number) =>
    void call("POST", `/api/tasks/${id}/stop`).then(setProblem);
  if (groups.length === 0 && studios.length === 0) return null;
  return (
    <>
      <ErrorLine className="text-sm">{problem}</ErrorLine>
      {groups.map((group) => (
        <section
          key={group.state}
          aria-label={SECTION[group.state].title}
          className="flex flex-col gap-2"
        >
          <h3 className="px-2 text-xs font-semibold text-foreground/80">
            {SECTION[group.state].title}
          </h3>
          <ul className="flex flex-col gap-3">
            {group.threads.map(({ conversationId, tasks: list }) => {
              const info = workspace?.conversations.find(
                (item) => item.id === conversationId,
              );
              const project = placeOf(workspace, conversationId).project;
              return (
                <li key={conversationId} className="rounded-xl bg-card p-3">
                  <button
                    type="button"
                    onClick={() => onOpen(conversationId)}
                    {...threadButton(conversationId)}
                    className="flex w-full items-center gap-2 rounded-md px-1 text-left text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <StatusIcon status={SECTION[group.state].status} />
                    <span className="min-w-0 flex-1 truncate">
                      {conversationId === workspace?.coordinator
                        ? workspace.profile.name
                        : (info?.title ?? `Conversation ${conversationId}`)}
                    </span>
                    <span className="shrink-0 text-xs font-normal text-muted-foreground">
                      {project?.name ?? "No project"}
                    </span>
                  </button>
                  <ul className="mt-2 flex flex-col">
                    {taskRows(list).map(({ task, says }) => (
                      <li
                        key={task.id}
                        className="flex items-center gap-2 pl-6 text-sm text-muted-foreground"
                      >
                        <span className="min-w-0 flex-1 truncate tabular-nums">
                          {stands(says, now)}
                        </span>
                        <IconButton
                          label={`Stop the ${label(task)}`}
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
      ))}
      {studios.length === 0 ? null : (
        <section aria-label="Studios" className="flex flex-col gap-2">
          <h3 className="px-2 text-xs font-semibold text-foreground/80">
            Studios
          </h3>
          <ul className="flex flex-col gap-3">
            {studios.map((studio) => (
              <li key={studio.id} className="rounded-xl bg-card p-3">
                <div className="flex items-center gap-2 px-1 text-sm font-medium">
                  <StatusIcon status="working" />
                  <span className="min-w-0 truncate">{studio.name}</span>
                </div>
                <ul className="mt-2 flex flex-col">
                  {studio.jobs.map((job) => (
                    <JobRow
                      key={job.id}
                      job={job}
                      now={now}
                      onStop={() =>
                        void call(
                          "POST",
                          `/api/studios/${studio.id}/jobs/${job.id}/stop`,
                        ).then(setProblem)
                      }
                    />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
