// The rows above the message box that show the work this conversation handed out: the conversations it delegated to, its
// subagents and its coding-agent runs, one row each with what it does now or what it asks. They appear when a worker
// starts, with Stop all while any still runs. A finished or stopped one stays until the owner sends the next message
// here; a failed one stays until it is opened; × clears them all.

import type {
  ProviderState,
  SubagentInfo,
  SubagentList,
  Workspace,
} from "@workstation/protocol";
import { cn, ErrorLine, IconButton, STATUS } from "@workstation/ui";
import { SquareIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ModelLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { useDoing } from "@/features/conversation/chat/steps/use-doing.ts";
import {
  type Named,
  useNamed,
} from "@/features/conversation/chat/transcript/ModelLine.tsx";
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

const underWay = (state: WorkerState) =>
  state.kind === "working" ||
  state.kind === "waiting" ||
  state.kind === "queued";

/** A command that goes on behind the turn has no steps to read. */
const opens = (worker: Worker) =>
  worker.kind !== "helper" || worker.step !== undefined;

function stateWords(state: WorkerState): string {
  return state.kind === "failed"
    ? `Failed: ${failureText(state.reason)}`
    : state.kind === "queued" && state.forMemory === true
      ? FOR_MEMORY
      : STATUS[state.kind].label;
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
  providers,
  sent,
  onOpen,
}: {
  conversationId: number;
  workspace: Workspace | undefined;
  /** For the names of their models. */
  providers: ProviderState | undefined;
  /** Messages the owner sent here: a new one clears the finished and stopped rows. */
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
  const named = useNamed(
    shown.flatMap(({ model }) => model ?? []),
    providers,
  );
  if (shown.length === 0) return null;

  const open = (worker: Worker) => {
    if (worker.kind === "helper") {
      if (worker.step === undefined) return;
      showHelper(conversationId, { id: worker.id, title: worker.title });
      tools.open("activity");
      return;
    }
    // Opened, one that has ended has been seen.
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
      className="mx-auto flex w-full max-w-[760px] shrink-0 items-start gap-1 px-2 pb-2"
    >
      <ul className="max-h-[calc(5*38px)] min-w-0 flex-1 overflow-y-auto">
        {shown.map((worker) => (
          <li key={worker.key}>
            <WorkerRow
              worker={worker}
              workspace={workspace}
              modelName={worker.model && named(worker.model)}
              onOpen={() => open(worker)}
            />
          </li>
        ))}
        <ErrorLine className="px-3">{problem}</ErrorLine>
      </ul>
      <span className="flex h-[38px] items-center">
        {active.length > 0 ? (
          <IconButton
            label="Stop all"
            className="text-muted-foreground"
            onClick={stopAll}
          >
            <SquareIcon />
          </IconButton>
        ) : (
          <IconButton
            label="Close the workers"
            className="text-muted-foreground"
            onClick={() => setSeen(new Set())}
          >
            <XIcon />
          </IconButton>
        )}
      </span>
    </section>
  );
}

/** One of them: its name, what it does now or asks, its model and for how long. */
function WorkerRow({
  worker,
  workspace,
  modelName,
  onOpen,
}: {
  worker: Worker;
  workspace: Workspace | undefined;
  modelName: Named | undefined;
  onOpen: () => void;
}) {
  const { state, title, since, question } = worker;
  const working = state.kind === "working";
  const doing = useDoing(
    workspace,
    working && worker.kind !== "helper" ? worker.id : undefined,
    worker.kind === "subagent" ? "agents" : "conversations",
  );
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-disabled={!opens(worker)}
      className={cn(
        "flex h-[38px] w-full items-center gap-4 rounded-[10px] px-3 text-left text-[13.5px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        opens(worker) ? "hover:bg-muted/60" : "cursor-default",
      )}
    >
      <span className="max-w-[45%] shrink-0 truncate font-medium text-foreground">
        {title}
      </span>
      <span
        className={cn(
          "min-w-0 truncate",
          working && "shimmer shimmer-duration-2600",
          state.kind === "waiting" && "text-info",
          state.kind === "failed" && "text-destructive",
        )}
      >
        {working
          ? (doing ?? "Working")
          : state.kind === "waiting"
            ? (question ?? "Needs you")
            : stateWords(state)}
      </span>
      <span className="flex-1" />
      {modelName === undefined ? null : (
        <span className="flex shrink-0 items-center gap-1.5 max-sm:hidden">
          <ModelLogo
            provider={modelName.model.provider}
            providerName={modelName.providerName}
            modelId={modelName.model.modelId}
            className="size-3.5"
          />
          {modelName.name}
        </span>
      )}
      <span className="min-w-11 shrink-0 text-right tabular-nums">
        {since === undefined || !underWay(state) ? null : (
          <RunStateTimer state={{ kind: "working", since }} />
        )}
      </span>
    </button>
  );
}
