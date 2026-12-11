// The panel's Agents tab: the conversation's subagents, running and finished, and its other live tasks (reminders,
// background work) with how long each has run and Stop. A subagent opens its own transcript here, read-only.
import type {
  Item,
  Page,
  SubagentInfo,
  SubagentList,
  TaskInfo,
  Workspace,
} from "@workstation/protocol";
import { ArrowLeftIcon, SquareIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Markdown } from "@/features/chat/Markdown.tsx";
import { ToolSteps } from "@/features/chat/ToolSteps.tsx";
import { DelegateRuns } from "@/features/panel/DelegateRuns.tsx";
import { label, state } from "@/features/tasks/TasksButton.tsx";
import { call } from "@/lib/api.ts";

function elapsed(since: number | undefined, now: number): string {
  if (since === undefined) return "";
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}m ${seconds % 60}s`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function AgentsTab({
  conversationId,
  workspace,
}: {
  conversationId: number;
  workspace: Workspace | undefined;
}) {
  const [agents, setAgents] = useState<SubagentInfo[]>();
  const [open, setOpen] = useState<SubagentInfo>();
  const [problem, setProblem] = useState<string>();
  const tasks = workspace?.tasks ?? [];
  const mine = tasks.filter((task) => task.conversationId === conversationId);
  const now = useNow(tasks.length > 0);
  // Read again when the live tasks change: a subagent started or ended.
  const taskKey = tasks.map((task) => task.id).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: taskKey is the reason to read again
  useEffect(() => {
    let current = true;
    void fetch(`/api/conversations/${conversationId}/agents`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: SubagentList | undefined) => {
        if (current && body !== undefined) setAgents(body.agents);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [conversationId, taskKey]);

  if (open !== undefined)
    return (
      <AgentTranscript
        agent={agents?.find((agent) => agent.id === open.id) ?? open}
        onBack={() => setOpen(undefined)}
      />
    );

  const byId = new Map(tasks.map((task) => [task.id, task]));
  const stop = (id: number) =>
    void call("POST", `/api/tasks/${id}/stop`).then(setProblem);
  // Tasks of this conversation other than its answer and the calls that own subagents.
  const subagentTasks = new Set(agents?.map((agent) => agent.taskId));
  const other = mine.filter(
    (task) =>
      !subagentTasks.has(task.id) &&
      task.kind !== "pi.generation" &&
      task.kind !== "pi.tool",
  );
  return (
    <div className="flex flex-col gap-4 pt-1 text-sm">
      {problem === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      <section className="flex flex-col gap-1">
        <h3 className="text-xs font-semibold text-foreground/80">Subagents</h3>
        {agents === undefined ? null : agents.length === 0 ? (
          <p className="text-muted-foreground">None yet.</p>
        ) : (
          <ul className="flex flex-col">
            {agents.map((agent) => {
              const task = byId.get(agent.taskId);
              return (
                <li
                  key={agent.id}
                  className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted"
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left"
                    onClick={() => setOpen(agent)}
                  >
                    {agent.task || `Subagent ${agent.id}`}
                  </button>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {agent.running
                      ? `${agent.background ? "background · " : ""}${elapsed(task?.since, now)}`
                      : "done"}
                  </span>
                  {agent.running ? (
                    <StopButton
                      title="Stop this subagent"
                      onClick={() => stop(agent.taskId)}
                      disabled={task?.stopping ?? false}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <DelegateRuns
        conversationId={conversationId}
        tasks={tasks}
        onStop={stop}
      />
      {other.length === 0 ? null : (
        <section className="flex flex-col gap-1">
          <h3 className="text-xs font-semibold text-foreground/80">Tasks</h3>
          <ul className="flex flex-col">
            {other.map((task) => (
              <TaskRow key={task.id} task={task} now={now} onStop={stop} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TaskRow({
  task,
  now,
  onStop,
}: {
  task: TaskInfo;
  now: number;
  onStop: (id: number) => void;
}) {
  return (
    <li className="group flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted">
      <span className="min-w-0 flex-1 truncate">{label(task)}</span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {task.status === "sleeping" && task.until !== undefined
          ? `next ${new Date(task.until).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}`
          : `${state(task)} · ${elapsed(task.since, now)}`}
      </span>
      <StopButton
        title={`Stop ${label(task)}`}
        onClick={() => onStop(task.id)}
        disabled={task.stopping}
      />
    </li>
  );
}

function StopButton({
  title,
  onClick,
  disabled,
}: {
  title: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={title}
      title="Stop"
      disabled={disabled}
      onClick={onClick}
    >
      <SquareIcon />
    </Button>
  );
}

type ToolCallBlock = Extract<
  Extract<Item, { kind: "assistant" }>["blocks"][number],
  { type: "toolCall" }
>;
type ToolResultItem = Extract<Item, { kind: "toolResult" }>;

function stepOf(block: ToolCallBlock, result: ToolResultItem | undefined) {
  return {
    callId: block.callId,
    name: block.name,
    arguments: block.arguments,
    ...(result === undefined ? {} : { result }),
  };
}

/** A subagent's transcript, read-only, read again every two seconds while it runs. */
function AgentTranscript({
  agent,
  onBack,
}: {
  agent: SubagentInfo;
  onBack: () => void;
}) {
  const [items, setItems] = useState<Item[]>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let current = true;
    const read = () =>
      void fetch(`/api/agents/${agent.id}/messages?limit=100`)
        .then(async (response) => {
          if (!response.ok) throw new Error(String(response.status));
          return (await response.json()) as Page;
        })
        .then((page) => {
          if (current) setItems(page.items);
        })
        .catch(() => {
          if (current) setProblem("Its transcript could not be read.");
        });
    read();
    const timer = agent.running ? setInterval(read, 2000) : undefined;
    return () => {
      current = false;
      if (timer !== undefined) clearInterval(timer);
    };
  }, [agent.id, agent.running]);
  const results = new Map(
    (items ?? []).flatMap((item) =>
      item.kind === "toolResult" ? [[item.callId, item] as const] : [],
    ),
  );
  return (
    <div className="flex flex-col gap-3 pt-1 text-sm">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="xs" onClick={onBack}>
          <ArrowLeftIcon />
          Agents
        </Button>
        <span className="text-xs text-muted-foreground">
          {agent.running ? "Running" : "Finished"} · read-only
        </span>
      </div>
      {problem === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      {(items ?? []).map((item) => {
        if (item.kind === "user")
          return (
            <div
              key={item.id}
              className="rounded-lg bg-muted px-3 py-2 whitespace-pre-wrap"
            >
              {item.text.text}
            </div>
          );
        if (item.kind === "assistant")
          return (
            <div key={item.id} className="flex flex-col gap-2">
              {item.blocks.map((block, index) =>
                block.type === "text" ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: blocks have no identity of their own
                  <Markdown key={index} text={block.text.text} />
                ) : block.type === "toolCall" ? (
                  <ToolSteps
                    key={block.callId}
                    steps={[stepOf(block, results.get(block.callId))]}
                  />
                ) : null,
              )}
              {item.error === undefined ? null : (
                <p className="text-xs text-destructive">{item.error}</p>
              )}
            </div>
          );
        if (item.kind === "note")
          return (
            <p key={item.id} className="text-xs text-muted-foreground">
              {item.text}
            </p>
          );
        return null;
      })}
    </div>
  );
}
