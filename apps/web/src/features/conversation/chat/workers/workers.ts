// The workers of one conversation for its tray: the conversations it delegated to (as a coordinator, or with
// `admin_delegate`), its subagents, and Claude Code's agents that go on while it is free, each with what its row shows.
import type { ModelRef, SubagentInfo, Workspace } from "@workstation/protocol";
import { type RunState, runState } from "@/state/conversations/run-state.ts";
import { questionFor } from "@/state/workspace/questions.ts";

/** A row's state: the sidebar's, with "done" in place of idle, and "stopped" for work stopped before it answered. */
export type WorkerState =
  | Exclude<RunState, { kind: "idle" | "unread" }>
  | { kind: "done" }
  | { kind: "stopped" };

export type Worker = {
  key: string;
  title: string;
  state: WorkerState;
  /** When it began, while it is at work or waits. */
  since?: number | undefined;
  model?: ModelRef;
  /** What it asks the person. */
  question?: string | undefined;
} & (
  | { kind: "conversation"; id: number }
  | { kind: "subagent"; id: number; taskId: number; task: string }
  | { kind: "helper"; id: string; step?: string | undefined }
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
      const question = questionFor(workspace, item.id)?.title;
      return {
        key: `conversation:${item.id}`,
        kind: "conversation",
        id: item.id,
        title: item.title,
        model: item.model,
        since: item.busySince,
        question,
        state:
          state.kind !== "idle" && state.kind !== "unread"
            ? state
            : // It ended its turn with a question, which its Lead asked for it.
              question !== undefined
              ? { kind: "waiting" }
              : item.stopped === true
                ? { kind: "stopped" }
                : { kind: "done" },
      };
    });
  // A coordinator's background agent is also a worker conversation: its conversation stands for it.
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
        since: agent.running ? agent.startedAt : undefined,
        question: questionFor(workspace, agent.id)?.title,
        state: !agent.running
          ? { kind: "done" }
          : agent.queued === true
            ? {
                kind: "queued",
                ...(agent.waitsForMemory === true ? { forMemory: true } : {}),
              }
            : waiting
              ? { kind: "waiting" }
              : { kind: "working", since: agent.startedAt },
      };
    });
  // What goes on inside Claude Code has no conversation to open; an agent's steps can be read by the call it began with.
  const helpers: Worker[] = (
    workspace?.conversations.find((item) => item.id === conversationId)
      ?.helpers ?? []
  ).map(({ id, title, since, step }) => ({
    key: `helper:${id}`,
    kind: "helper",
    id,
    step,
    title,
    since,
    state: { kind: "working", since },
  }));
  return [...conversations, ...agents, ...helpers];
}
