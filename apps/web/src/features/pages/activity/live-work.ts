// What is under way, by the thread that owns it, sorted by the state that thread is in everywhere else in the app: a
// thread that waits on the owner is not running, and neither is one that only has a reminder set for later. An agent that
// has answered and sleeps is not under way at all.
import type { TaskInfo, Workspace } from "@workstation/protocol";
import { asksOwner, atWork } from "@/features/conversation/tasks/task-text.ts";
import { runState } from "@/state/conversations/run-state.ts";

export type LiveState = "waiting" | "working" | "parked" | "later";

export type LiveThread = {
  conversationId: number;
  state: LiveState;
  tasks: TaskInfo[];
};

const ORDER: readonly LiveState[] = ["waiting", "working", "parked", "later"];

/** Each state that has threads, what needs the owner first; in each, the longest running first. */
export function liveWork(
  workspace: Pick<Workspace, "tasks" | "conversations"> | undefined,
  now: number,
): { state: LiveState; threads: LiveThread[] }[] {
  const owners = new Map<number, TaskInfo[]>();
  for (const task of atWork(workspace?.tasks ?? []))
    owners.set(task.conversationId, [
      ...(owners.get(task.conversationId) ?? []),
      task,
    ]);
  const started = (thread: LiveThread) =>
    Math.min(...thread.tasks.map((task) => task.since ?? now));
  const threads = [...owners].map(([conversationId, tasks]): LiveThread => {
    const info = workspace?.conversations.find(
      (item) => item.id === conversationId,
    );
    // A subagent's own thread is not in the list: it waits when one of its tasks sleeps on an answer.
    const kind =
      info !== undefined
        ? runState(info, false).kind
        : tasks.some(asksOwner)
          ? "waiting"
          : "idle";
    return {
      conversationId,
      tasks,
      state:
        kind === "waiting" || kind === "parked" || kind === "working"
          ? kind
          : tasks.every((task) => task.until !== undefined)
            ? "later"
            : "working",
    };
  });
  return ORDER.flatMap((state) => {
    const of = threads
      .filter((thread) => thread.state === state)
      .sort((a, b) => started(a) - started(b));
    return of.length === 0 ? [] : [{ state, threads: of }];
  });
}
