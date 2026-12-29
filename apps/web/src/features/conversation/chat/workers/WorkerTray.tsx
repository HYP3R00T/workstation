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
  ErrorLine,
  Hint,
  IconButton,
  STATUS,
  type Status,
  StatusIcon,
} from "@workstation/ui";
import { SquareIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  failureText,
  RunStateTimer,
} from "@/features/conversation/conversation-list/RunStateMark.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { FOR_MEMORY } from "@/state/conversations/run-state.ts";
import { requestAgent } from "@/state/window/open-agent.ts";
import { useShell } from "@/state/window/shell.ts";
import { showHelper } from "@/state/window/shown-answer.ts";
import { useTools } from "@/state/window/side-tools.ts";
import { type Worker, type WorkerState, workersOf } from "./workers.ts";

/** A chip's status: a finished worker is a new result to read, in green, until the chip clears. */
function chipStatus(state: WorkerState): Status {
  return state.kind === "done" ? "new" : state.kind;
}

const underWay = (state: WorkerState) =>
  state.kind === "working" ||
  state.kind === "waiting" ||
  state.kind === "queued";

/** A command that goes on behind the turn has no steps to read. */
const opens = (worker: Worker) =>
  worker.kind !== "helper" || worker.step !== undefined;

function chipLabel(state: WorkerState): string {
  return state.kind === "failed"
    ? `Failed: ${failureText(state.reason)}`
    : state.kind === "done"
      ? "Done"
      : state.kind === "queued" && state.forMemory === true
        ? FOR_MEMORY
        : STATUS[chipStatus(state)].label;
}

/** This conversation's subagents, read again when a live task starts or ends. */
export function useSubagents(
  conversationId: number,
  workspace: Workspace | undefined,
): SubagentInfo[] | undefined {
  return useFetched<SubagentList>(
    `/api/conversations/${conversationId}/agents`,
    0,
    (workspace?.tasks ?? []).map((task) => task.id).join(","),
  ).value?.agents;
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
  const tools = useTools();
  const subagents = useSubagents(conversationId, workspace);
  const all = workersOf(conversationId, workspace, subagents);
  const active = all.filter((worker) => underWay(worker.state));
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
    if (worker.kind === "helper") {
      if (worker.step === undefined) return;
      showHelper(conversationId, { id: worker.id, title: worker.title });
      tools.open("activity");
      return;
    }
    // Opened, a chip that has ended has been seen.
    if (!underWay(worker.state))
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
    tools.open("agents");
  };
  const stopAll = () => {
    setProblem(undefined);
    void Promise.all(
      active.map((worker) =>
        worker.kind === "conversation"
          ? call("POST", `/api/conversations/${worker.id}/stop`)
          : worker.kind === "helper"
            ? call(
                "POST",
                `/api/conversations/${conversationId}/helpers/${worker.id}/stop`,
              )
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
                  aria-disabled={!opens(worker)}
                  className={cn(
                    "flex h-7 max-w-56 items-center gap-1.5 rounded-full px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    opens(worker) ? "hover:brightness-125" : "cursor-default",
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
      <ErrorLine className="self-center">{problem}</ErrorLine>
      {active.length > 0 ? (
        <Button variant="ghost" size="xs" onClick={stopAll}>
          <SquareIcon />
          Stop all
        </Button>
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
