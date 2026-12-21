// The task panel: Durable's live tasks, from the status bar. Each conversation's work is one tree: its answer, the
// tool calls in it, and a subagent's own work under the call that started it. Stop ends a task and what it owns.
import type { ConversationInfo, TaskInfo } from "@workstation/protocol";
import {
  Button,
  Hint,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { ListTreeIcon, SquareIcon } from "lucide-react";
import { useState } from "react";
import { call } from "@/lib/api.ts";

const KIND: Record<string, string> = {
  "pi.generation": "Answer",
  "pi.tool": "Tool call",
  "pi.compaction": "Summary",
  "workstation.reminder": "Reminder",
  "workstation.repeating-reminder": "Repeating reminder",
  "workstation.agent": "Background agent",
  "workstation.agent-message": "Message to an agent",
};

export function label(task: TaskInfo): string {
  if (task.conversations.length > 0) return "Subagent";
  if (task.signals?.includes("workstation.ask-answer"))
    return "Question for you";
  return KIND[task.kind] ?? task.kind;
}

export function state(task: TaskInfo): string {
  if (task.stopping) return "stopping";
  if (task.signals?.includes("pi.submission-settled")) return "waiting";
  if (task.status === "sleeping" && task.until !== undefined)
    return `until ${new Date(task.until).toLocaleTimeString()}`;
  return task.status;
}

function Tree({
  task,
  depth,
  tree,
  onStop,
}: {
  task: TaskInfo;
  depth: number;
  tree: ReadonlyMap<number, readonly TaskInfo[]>;
  onStop: (id: number) => void;
}) {
  const children = tree.get(task.id) ?? [];
  return (
    <li>
      <div
        className="group flex items-center gap-2 rounded-md py-0.5 pr-1 hover:bg-muted"
        style={{ paddingLeft: `${depth * 0.75 + 0.25}rem` }}
      >
        <span className="flex-1 truncate">{label(task)}</span>
        <span className="text-xs text-muted-foreground">{state(task)}</span>
        <IconButton
          label={`Stop ${label(task)}`}
          disabled={task.stopping}
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          onClick={() => onStop(task.id)}
        >
          <SquareIcon />
        </IconButton>
      </div>
      {children.length > 0 ? (
        <ul>
          {children.map((child) => (
            <Tree
              key={child.id}
              task={child}
              depth={depth + 1}
              tree={tree}
              onStop={onStop}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Children by parent task: owned tasks, and the top tasks of conversations a task owns. */
function childrenOf(tasks: readonly TaskInfo[]): {
  children: Map<number, TaskInfo[]>;
  roots: TaskInfo[];
} {
  const ids = new Set(tasks.map((task) => task.id));
  const ownerOfConversation = new Map<number, number>();
  for (const task of tasks)
    for (const conversation of task.conversations)
      ownerOfConversation.set(conversation, task.id);
  const children = new Map<number, TaskInfo[]>();
  const roots: TaskInfo[] = [];
  for (const task of tasks) {
    const parent =
      task.owner !== undefined && ids.has(task.owner)
        ? task.owner
        : ownerOfConversation.get(task.conversationId);
    if (parent === undefined) roots.push(task);
    else children.set(parent, [...(children.get(parent) ?? []), task]);
  }
  return { children, roots };
}

export function TasksButton({
  tasks,
  conversations,
}: {
  tasks: readonly TaskInfo[];
  conversations: readonly ConversationInfo[];
}) {
  const [problem, setProblem] = useState<string>();
  if (tasks.length === 0) return null;
  const { children, roots } = childrenOf(tasks);
  const title = (id: number) =>
    conversations.find((conversation) => conversation.id === id)?.title ??
    `Conversation ${id}`;
  const byConversation = new Map<number, TaskInfo[]>();
  for (const root of roots)
    byConversation.set(root.conversationId, [
      ...(byConversation.get(root.conversationId) ?? []),
      root,
    ]);
  const stop = (id: number) =>
    void call("POST", `/api/tasks/${id}/stop`).then(setProblem);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Hint
            label="Running tasks"
            render={
              <Button
                aria-label="Running tasks"
                variant="ghost"
                size="xs"
                className="gap-1.5 px-1.5 font-normal text-muted-foreground hover:bg-sidebar-accent"
              />
            }
          />
        }
      >
        <ListTreeIcon className="size-3.5" />
        <span className="tabular-nums">{tasks.length}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-80 gap-2 p-2">
        {problem === undefined ? null : (
          <p role="alert" className="px-1 text-xs text-destructive">
            {problem}
          </p>
        )}
        {[...byConversation].map(([conversationId, top]) => (
          <section key={conversationId} className="flex flex-col gap-0.5">
            <h3 className="truncate px-1 text-xs font-semibold text-foreground/80">
              {title(conversationId)}
            </h3>
            <ul className="text-sm">
              {top.map((task) => (
                <Tree
                  key={task.id}
                  task={task}
                  depth={0}
                  tree={children}
                  onStop={stop}
                />
              ))}
            </ul>
          </section>
        ))}
      </PopoverContent>
    </Popover>
  );
}
