// The strip above the message box that shows the work this conversation handed out: the conversations it delegated
// to, its subagents and its coding-agent runs, one chip each with the same marks as the sidebar. It appears when a
// worker starts and has Stop all while any still runs. A finished or stopped chip stays until the owner sends the
// next message here; a failed one stays until it is opened; × clears them all.
import type {
  SubagentInfo,
  SubagentList,
  Workspace,
} from "@workstation/protocol";
import {
  Button,
  cn,
  Hint,
  IconButton,
  STATUS,
  type Status,
  StatusIcon,
} from "@workstation/ui";
import { SquareIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useShell } from "@/app/shell.tsx";
import {
  failureText,
  RunStateTimer,
} from "@/features/conversations/RunStateMark.tsx";
import { useDelegates } from "@/features/panel/DelegateRuns.tsx";
import { requestAgent } from "@/features/panel/open-agent.ts";
import { useOpenToolbox } from "@/features/split/pane.tsx";
import { call } from "@/lib/api.ts";
import { type Worker, type WorkerState, workersOf } from "./workers.ts";

/** A chip's status: a finished worker is a new result to read, in green, until the chip clears. */
function chipStatus(state: WorkerState): Status {
  return state.kind === "done" ? "new" : state.kind;
}

function chipLabel(state: WorkerState): string {
  return state.kind === "failed"
    ? `Failed: ${failureText(state.reason)}`
    : state.kind === "done"
      ? "Done"
      : STATUS[chipStatus(state)].label;
}

/** This conversation's subagents, read again when a live task starts or ends. */
function useSubagents(
  conversationId: number,
  workspace: Workspace | undefined,
): SubagentInfo[] | undefined {
  const [agents, setAgents] = useState<SubagentInfo[]>();
  const taskKey = (workspace?.tasks ?? []).map((task) => task.id).join(",");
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
  return agents;
}

export function WorkerTray({
  conversationId,
  workspace,
  sent,
  onOpen,
}: {
  conversationId: number;
  workspace: Workspace | undefined;
  /** Messages the owner sent here: a new one clears the finished and stopped chips. */
  sent: number;
  /** Opens a conversation it delegated to. */
  onOpen?: (id: number) => void;
}) {
  const shell = useShell();
  const openToolbox = useOpenToolbox();
  const subagents = useSubagents(conversationId, workspace);
  const delegates = useDelegates(conversationId, workspace?.tasks ?? []);
  const all = workersOf(conversationId, workspace, subagents, delegates);
  const active = all.filter(
    (worker) =>
      worker.state.kind === "working" || worker.state.kind === "waiting",
  );
  // The workers seen running since the tray last opened; it shows them until it is closed.
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<string>();
  const activeKey = active.map((worker) => worker.key).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: activeKey stands for the active workers
  useEffect(() => {
    if (active.length === 0) return;
    setSeen((current) =>
      active.every((worker) => current.has(worker.key))
        ? current
        : new Set([...current, ...active.map((worker) => worker.key)]),
    );
  }, [activeKey]);
  const last = useRef(conversationId);
  useEffect(() => {
    if (last.current === conversationId) return;
    last.current = conversationId;
    setSeen(new Set());
    setProblem(undefined);
  }, [conversationId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new message clears them
  useEffect(() => {
    if (sent === 0) return;
    const settled = new Set(
      all
        .filter(
          (worker) =>
            worker.state.kind === "done" || worker.state.kind === "stopped",
        )
        .map((worker) => worker.key),
    );
    setSeen(
      (current) => new Set([...current].filter((key) => !settled.has(key))),
    );
  }, [sent]);

  const shown = all.filter((worker) => seen.has(worker.key));
  if (shown.length === 0) return null;

  const open = (worker: Worker) => {
    // Opened, a chip that has ended has been seen.
    if (worker.state.kind !== "working" && worker.state.kind !== "waiting")
      setSeen(
        (current) => new Set([...current].filter((key) => key !== worker.key)),
      );
    if (worker.kind === "conversation") {
      shell.closePreferences();
      if (onOpen !== undefined) onOpen(worker.id);
      // The coordinator's window has no onOpen: the app opens it, as the Delegate card does.
      else
        window.dispatchEvent(
          new CustomEvent("workstation:open-conversation", {
            detail: worker.id,
          }),
        );
      return;
    }
    if (worker.kind === "subagent") requestAgent(worker.task, worker.id);
    openToolbox("agents");
  };
  const stopAll = () => {
    setProblem(undefined);
    void Promise.all(
      active.map((worker) =>
        worker.kind === "conversation"
          ? call("POST", `/api/conversations/${worker.id}/stop`)
          : call("POST", `/api/tasks/${worker.taskId}/stop`),
      ),
    ).then((problems) => setProblem(problems.find((item) => item)));
  };

  return (
    <section
      aria-label="Workers"
      className="mx-auto flex w-full max-w-3xl items-start gap-2 px-5 pb-2"
    >
      <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">
        {shown.map((worker) => (
          <li key={worker.key}>
            <Hint
              label={`${worker.title} · ${chipLabel(worker.state)}`}
              render={
                <button
                  type="button"
                  onClick={() => open(worker)}
                  className={cn(
                    "flex h-7 max-w-56 items-center gap-1.5 rounded-full px-2.5 text-xs outline-none hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ring",
                    STATUS[chipStatus(worker.state)].tint,
                  )}
                />
              }
            >
              <StatusIcon
                status={chipStatus(worker.state)}
                label={chipLabel(worker.state)}
                dot
              />
              {worker.label === undefined ? null : (
                <span className="shrink-0 text-muted-foreground">
                  {worker.label}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">{worker.title}</span>
              {worker.state.kind === "working" ? (
                <span className="shrink-0 tabular-nums">
                  <RunStateTimer state={worker.state} />
                </span>
              ) : null}
            </Hint>
          </li>
        ))}
      </ul>
      {problem === undefined ? null : (
        <p role="alert" className="self-center text-xs text-destructive">
          {problem}
        </p>
      )}
      {active.length > 0 ? (
        <Hint
          label="Stop every worker that is still running"
          render={<Button variant="ghost" size="xs" onClick={stopAll} />}
        >
          <SquareIcon />
          Stop all
        </Hint>
      ) : (
        <IconButton
          label="Close the workers"
          onClick={() => setSeen(new Set())}
        >
          <XIcon />
        </IconButton>
      )}
    </section>
  );
}
