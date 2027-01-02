// What a live task is doing, in the owner's words: never the engine's names for its kinds, phases and states.
import type { TaskInfo } from "@workstation/protocol";
import { friendlyTime } from "@/features/conversation/schedules/form.ts";
import { elapsed } from "@/state/conversations/run-state.ts";

/** Whether it sleeps until the owner answers its question. */
export function asksOwner(task: TaskInfo): boolean {
  return task.signals?.includes("workstation.ask-answer") === true;
}

const AGENT = "workstation.agent";

/**
 * The tasks that do something. A background agent's own task sleeps on after the agent answered, for days and over
 * restarts, so that it can be messaged again: it works only while a message to it waits for its answer, and since then.
 */
export function atWork(tasks: readonly TaskInfo[]): TaskInfo[] {
  return tasks.flatMap((task) => {
    if (task.kind !== AGENT || task.status !== "sleeping" || task.stopping)
      return [task];
    const since = tasks
      .filter(
        (item) =>
          item.kind === "workstation.agent-message" && item.owner === task.id,
      )
      .map((item) => item.since ?? task.since);
    if (since.length === 0) return [];
    const known = since.filter((at) => at !== undefined);
    return [known.length === 0 ? task : { ...task, since: Math.min(...known) }];
  });
}

/** What it is, for its Stop button. */
export function label(task: TaskInfo): string {
  if (task.conversations.length > 0) return "subagent";
  switch (task.kind) {
    case "pi.generation":
      return "answer";
    case "pi.tool":
      return asksOwner(task) ? "question" : "tool";
    case "pi.compaction":
      return "summary";
    case "workstation.reminder":
    case "workstation.repeating-reminder":
      return "reminder";
    case AGENT:
      return "background agent";
    case "workstation.agent-message":
      return "message to an agent";
    case "workstation.command":
      return "command";
    default:
      return "background work";
  }
}

/** Whether it sleeps until something happens, such as a command's end or a file's change. */
const sleeps = (task: TaskInfo): boolean =>
  task.signals?.includes("workstation.wake") === true;

/** What it does, without for how long: "Using tools". */
export function doing(task: TaskInfo): string {
  if (task.stopping) return "Stopping";
  if (asksOwner(task)) return "Waiting on your answer";
  if (sleeps(task)) return "Waiting";
  if (task.conversations.length > 0) return "Subagent working";
  switch (task.kind) {
    case "pi.generation":
      if (task.phase === "tools") return "Using tools";
      return task.phase === "retry" ? "Trying again" : "Writing";
    case "pi.tool":
      return "Using a tool";
    case "pi.compaction":
      return "Summarizing the conversation";
    case "workstation.reminder":
    case "workstation.repeating-reminder":
      return "Reminder";
    case AGENT:
      return "Background agent working";
    case "workstation.agent-message":
      return "Waiting for another agent's answer";
    case "workstation.command":
      return task.about ?? "Running a command";
    default:
      return "Working in the background";
  }
}

/** How it stands: "Waiting on your answer, 3m", or "Reminder, today at 8:40 PM" for one set for later. */
export function stands(task: TaskInfo, now: number): string {
  if (task.until !== undefined && !task.stopping)
    return `${doing(task)}, ${friendlyTime(task.until, now)}`;
  return task.since === undefined
    ? doing(task)
    : `${doing(task)}, ${elapsed(now - task.since)}`;
}

/**
 * The rows for a thread's tasks. An answer's tool calls are part of the answer, so they get no row of their own; a
 * question one of them asks is what the answer waits on, so the answer's row says that. A subagent keeps its row.
 */
export function taskRows(
  tasks: readonly TaskInfo[],
): { task: TaskInfo; says: TaskInfo }[] {
  const ids = new Set(tasks.map((task) => task.id));
  const partOf = (task: TaskInfo) =>
    task.kind === "pi.tool" &&
    task.conversations.length === 0 &&
    task.owner !== undefined &&
    ids.has(task.owner);
  // The row a call belongs to: a call can make calls of its own, as a tool made of steps does.
  const rowOf = (task: TaskInfo): number => {
    const owner = partOf(task) && tasks.find(({ id }) => id === task.owner);
    return owner ? rowOf(owner) : task.id;
  };
  return tasks
    .filter((task) => !partOf(task))
    .map((task) => {
      const within = tasks.filter(
        (item) => item !== task && rowOf(item) === task.id,
      );
      return {
        task,
        says: within.find(asksOwner) ?? within.find(sleeps) ?? task,
      };
    });
}
