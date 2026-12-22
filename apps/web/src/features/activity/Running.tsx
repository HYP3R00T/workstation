// What is under way, on every conversation.

import type { Workspace } from "@workstation/protocol";
import {
  ErrorLine,
  IconButton,
  STATUS,
  type Status,
  StatusIcon,
} from "@workstation/ui";
import { SquareIcon } from "lucide-react";
import { useState } from "react";
import { label, state } from "@/features/tasks/task-text.ts";
import { call } from "@/lib/api.ts";
import { useNow } from "@/lib/use-now.ts";
import { elapsed } from "@/state/run-state.ts";
import { placeOf } from "@/state/workspace.ts";
import { type LiveState, liveWork } from "./live-work.ts";

const SECTION: Record<LiveState, { title: string; status: Status }> = {
  waiting: { title: STATUS.waiting.label, status: "waiting" },
  working: { title: "Running now", status: "working" },
  parked: { title: STATUS.parked.label, status: "parked" },
  later: { title: "Set for later", status: "parked" },
};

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
  const stop = (id: number) =>
    void call("POST", `/api/tasks/${id}/stop`).then(setProblem);
  if (groups.length === 0) return null;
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
                    className="flex w-full items-center gap-2 rounded-md px-1 text-left text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <StatusIcon status={SECTION[group.state].status} />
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
      ))}
    </>
  );
}
