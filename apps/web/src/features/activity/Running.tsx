// What runs now, on every conversation.

import type { TaskInfo, Workspace } from "@workstation/protocol";
import { ErrorLine, IconButton, StatusIcon } from "@workstation/ui";
import { SquareIcon } from "lucide-react";
import { useState } from "react";
import { elapsed } from "@/features/conversations/run-state.ts";
import { placeOf } from "@/features/conversations/workspace.ts";
import { useNow } from "@/features/projects/use-now.ts";
import { label, state } from "@/features/tasks/task-text.ts";
import { call } from "@/lib/api.ts";

/** What runs now, by the thread that owns it, each piece with Stop. */
export function Running({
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
