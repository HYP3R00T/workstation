// The panel's Agents section, as in Codex: Active and Done counts, then the conversation's subagents and the tasks it
// handed to coding agents, one row each with how long ago it started. A subagent opens its own conversation here,
// read-only, with an arrow back. A card in the chat that names one opens it too. Reminders and other live tasks follow
// with Stop.
import type {
  DelegateRunInfo,
  Item,
  Page,
  SubagentInfo,
  SubagentList,
  TaskInfo,
  Workspace,
} from "@workstation/protocol";
import { Button, cn, Spinner } from "@workstation/ui";
import {
  ArrowLeftIcon,
  BotIcon,
  CheckIcon,
  SquareIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Markdown } from "@/features/chat/Markdown.tsx";
import { MessageFrom } from "@/features/chat/MessageFrom.tsx";
import { TaskCard } from "@/features/chat/TaskCard.tsx";
import { ToolSteps } from "@/features/chat/ToolSteps.tsx";
import { useDelegates } from "@/features/panel/DelegateRuns.tsx";
import { DelegateSessionActions } from "@/features/panel/DelegateSession.tsx";
import {
  takeAgentRequest,
  useAgentRequest,
} from "@/features/panel/open-agent.ts";
import { SetupSection } from "@/features/setup/SetupSection.tsx";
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

/** How long ago, in the one largest unit: "now", "5m", "2h", "3d". */
function ago(since: number | undefined, now: number): string {
  if (since === undefined) return "";
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  if (seconds < 10) return "now";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

function useNow(interval: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}

/** The first line of a task, without its Markdown marks. */
function titleOf(task: string, fallback: string): string {
  const line =
    task
      .replace(/^[#>*\-\s]+/, "")
      .split("\n", 1)[0]
      ?.trim() ?? "";
  return line === "" ? fallback : line;
}

const ROW = "flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm";

export function AgentsTab({
  conversationId,
  workspace,
  onFocus,
}: {
  conversationId: number;
  workspace: Workspace | undefined;
  /** Tells the panel a transcript is open, so it can give it the room. */
  onFocus: (focused: boolean) => void;
}) {
  const [agents, setAgents] = useState<SubagentInfo[]>();
  const [open, setOpen] = useState<SubagentInfo>();
  const [problem, setProblem] = useState<string>();
  const request = useAgentRequest();
  const tasks = workspace?.tasks ?? [];
  const mine = tasks.filter((task) => task.conversationId === conversationId);
  const now = useNow(5000);
  const delegates = useDelegates(conversationId, tasks);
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

  // A card in the chat asked for the subagent that was given this task.
  useEffect(() => {
    if (request === undefined || agents === undefined) return;
    const wanted = request.task.trim().slice(0, 80);
    const found =
      agents.find((agent) => agent.id === request.id) ??
      agents.find((agent) => wanted !== "" && agent.task.includes(wanted));
    if (found !== undefined) setOpen(found);
    takeAgentRequest();
  }, [request, agents]);

  const reading = open !== undefined;
  useEffect(() => {
    onFocus(reading);
    return () => onFocus(false);
  }, [reading, onFocus]);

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
  const runs = delegates?.runs ?? [];
  const active =
    (agents ?? []).filter((agent) => agent.running).length +
    runs.filter((run) => run.status === "running").length;
  const total = (agents?.length ?? 0) + runs.length;
  const labels = new Map(
    (delegates?.agents ?? []).map((agent) => [agent.id, agent.label]),
  );
  // No subagent, run or task yet: no section.
  if (total === 0 && other.length === 0) return null;
  return (
    <SetupSection
      id="panel-agents"
      title="Agents"
      summary={
        total === 0 ? "None yet" : `${active} active · ${total - active} done`
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {problem === undefined ? null : (
          <p role="alert" className="text-xs text-destructive">
            {problem}
          </p>
        )}
        {total === 0 ? null : (
          <ul className="flex flex-col">
            {(agents ?? []).map((agent) => {
              const task = byId.get(agent.taskId);
              return (
                <li key={agent.id} className={cn(ROW, "pr-1 hover:bg-muted")}>
                  <button
                    type="button"
                    onClick={() => setOpen(agent)}
                    className="flex h-8 min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <StatusIcon running={agent.running} Icon={BotIcon} />
                    <span className="min-w-0 flex-1 truncate">
                      {titleOf(agent.task, `Subagent ${agent.id}`)}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {ago(agent.startedAt ?? task?.since, now)}
                    </span>
                  </button>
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
            {runs.map((run) => (
              <RunRow
                key={run.id}
                run={run}
                name={labels.get(run.agent) ?? run.agent}
                terminal={delegates?.terminal ?? false}
                onStop={stop}
              />
            ))}
          </ul>
        )}
        {other.length === 0 ? null : (
          <ul className="flex flex-col">
            {other.map((task) => (
              <TaskRow key={task.id} task={task} now={now} onStop={stop} />
            ))}
          </ul>
        )}
      </div>
    </SetupSection>
  );
}

function StatusIcon({
  running,
  Icon,
}: {
  running: boolean;
  Icon: typeof BotIcon;
}) {
  return (
    <span
      role="img"
      aria-label={running ? "Active" : "Done"}
      className="grid size-4 shrink-0 place-items-center text-muted-foreground"
    >
      {running ? <Spinner className="size-3.5" /> : <Icon className="size-4" />}
    </span>
  );
}

function RunRow({
  run,
  name,
  terminal,
  onStop,
}: {
  run: DelegateRunInfo;
  name: string;
  terminal: boolean;
  onStop: (taskId: number) => void;
}) {
  const running = run.status === "running";
  return (
    <li className={cn(ROW, "pr-1 hover:bg-muted")}>
      <StatusIcon running={running} Icon={SquareTerminalIcon} />
      <span className="min-w-0 flex-1 truncate" title={run.task}>
        <span className="text-muted-foreground">{name}: </span>
        {titleOf(run.task, run.task)}
      </span>
      <DelegateSessionActions run={run} terminal={terminal} />
      {running ? (
        <StopButton
          title="Stop this agent"
          onClick={() => onStop(run.taskId)}
          disabled={false}
        />
      ) : (
        <CheckIcon
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-label="Done"
        />
      )}
    </li>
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
    <li className={cn(ROW, "pr-1 hover:bg-muted")}>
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
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Back to agents"
          onClick={onBack}
        >
          <ArrowLeftIcon />
        </Button>
        <span className="min-w-0 flex-1 truncate font-medium">
          {titleOf(agent.task, `Subagent ${agent.id}`)}
        </span>
        {agent.running ? <Spinner className="size-3.5" /> : null}
      </div>
      {problem === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      )}
      {(items ?? []).map((item, index) => {
        if (item.kind === "user" && index === 0)
          return <TaskCard key={item.id} text={item.text.text} />;
        if (item.kind === "user")
          return (
            <div key={item.id} className="flex flex-col items-start gap-1">
              <MessageFrom from={item.from} />
              <div className="rounded-lg bg-muted px-3 py-2 whitespace-pre-wrap">
                {item.text.text}
              </div>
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
