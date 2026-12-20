// The workers of one conversation for its tray: the conversations it delegated to (as a coordinator, or with
// `admin_delegate`), its subagents, and the runs it handed to coding agents, each with the state its chip shows.
import type {
  DelegateList,
  SubagentInfo,
  Workspace,
} from "@workstation/protocol";
import { type RunState, runState } from "../conversations/run-state.ts";

/** A chip's state: the sidebar's, with "done" in place of idle, and "stopped" for work stopped before it answered. */
export type WorkerState =
  | Exclude<RunState, { kind: "idle" | "unread" }>
  | { kind: "done" }
  | { kind: "stopped" };

export type Worker = {
  key: string;
  title: string;
  /** Who does the work, where it is not this app's own agent: "Codex", "Claude Code". */
  label?: string;
  state: WorkerState;
} & (
  | { kind: "conversation"; id: number }
  | { kind: "subagent"; id: number; taskId: number; task: string }
  | { kind: "run"; taskId: number }
);

/** The signal a question for the owner parks on. */
const ASK_SIGNAL = "workstation.ask-answer";

/** The first line of a task, without its Markdown marks. */
export function titleOf(task: string, fallback: string): string {
  const line =
    task
      // A task another agent handed over starts with who sent it: `<message from="agent" …>`.
      .replace(/^\s*<message\b[^>]*>/, "")
      .replace(/^[#>*\-\s]+/, "")
      .split("\n", 1)[0]
      ?.trim() ?? "";
  return line === "" ? fallback : line;
}

export function workersOf(
  conversationId: number,
  workspace: Workspace | undefined,
  subagents: readonly SubagentInfo[] | undefined,
  delegates: DelegateList | undefined,
): Worker[] {
  const tasks = workspace?.tasks ?? [];
  const conversations: Worker[] = (workspace?.conversations ?? [])
    .filter(
      (item) =>
        item.id !== conversationId &&
        (item.workerOf === conversationId ||
          item.delegatedBy === conversationId),
    )
    .map((item) => {
      const state = runState(item, false);
      return {
        key: `conversation:${item.id}`,
        kind: "conversation",
        id: item.id,
        title: item.title,
        state:
          state.kind !== "idle" && state.kind !== "unread"
            ? state
            : item.stopped === true
              ? { kind: "stopped" }
              : { kind: "done" },
      };
    });
  // A coordinator's background agent is also a worker conversation: its conversation chip stands for it.
  const filed = new Set(
    conversations.map((worker) =>
      worker.kind === "conversation" ? worker.id : -1,
    ),
  );
  const agents: Worker[] = (subagents ?? [])
    .filter((agent) => !filed.has(agent.id))
    .map((agent) => {
      // A subagent's own tasks run in its child conversation: one parked on a question waits on the owner.
      const waiting = tasks.some(
        (task) =>
          task.conversationId === agent.id &&
          (task.signals ?? []).some((signal) => signal.startsWith(ASK_SIGNAL)),
      );
      return {
        key: `subagent:${agent.id}`,
        kind: "subagent",
        id: agent.id,
        taskId: agent.taskId,
        task: agent.task,
        title: titleOf(agent.task, `Subagent ${agent.id}`),
        state: !agent.running
          ? { kind: "done" }
          : waiting
            ? { kind: "waiting" }
            : { kind: "working", since: agent.startedAt },
      };
    });
  const names = new Map(
    (delegates?.agents ?? []).map((agent) => [agent.id, agent.label]),
  );
  const runs: Worker[] = (delegates?.runs ?? []).map((run) => ({
    key: `run:${run.id}`,
    kind: "run",
    taskId: run.taskId,
    title: titleOf(run.task, run.task),
    label: names.get(run.agent) ?? run.agent,
    state:
      run.status === "running"
        ? { kind: "working", since: run.startedAt }
        : run.status === "failed"
          ? { kind: "failed", reason: "the agent reported a failure" }
          : run.status === "stopped"
            ? { kind: "stopped" }
            : { kind: "done" },
  }));
  return [...conversations, ...agents, ...runs];
}
