// Durable's task graph as the rest of Core sees it: which conversations are busy, since when, and what runs in each.
import type { TaskInfo } from "@workstation/protocol";
import { MESSAGE_TASK } from "../../agent/tools/agent/tasks.ts";
import { COMMAND_TASK } from "../../agent/tools/command/task.ts";
import { WAIT_SIGNAL } from "../../agent/tools/wait/tool.ts";
import type { TaskGraph } from "../../models/engine/durable.ts";
import { toTaskInfo } from "../../models/engine/tasks.ts";

/** The signal a question for the owner parks on: `ask_human`, and admin steps waiting for approval. */
export const ASK_SIGNAL = "workstation.ask-answer";

/** Busy conversations' state for the lists: when their work started, and whether it waits on the owner or on `wait`. */
export type Activity = Map<
  number,
  { since: number; waiting: boolean; parked: boolean }
>;

type LiveWork = {
  busy: Set<number>;
  /** Those, and the ones an agent they started still owes a report: free to talk, but not done with their work. */
  unfinished: Set<number>;
  activity: Activity;
  tasks: TaskInfo[];
};

export class LiveTasks {
  /** When this process first saw each live task, for how long it has run. */
  readonly #seen = new Map<number, number>();
  /** Those of its first look: they may have begun long before. */
  #old: ReadonlySet<number> | undefined;

  /** Whether `since` is when this task began. */
  saw(taskId: number): boolean {
    return this.#old?.has(taskId) === false;
  }

  /** `before` is the state it gave last; `commandOf` names the command of a task that runs one. */
  read(
    graph: TaskGraph,
    before: Activity,
    commandOf: (taskId: number) => string | undefined,
  ): LiveWork {
    const busy = new Set<number>();
    const unfinished = new Set<number>();
    for (const task of Object.values(graph.tasks)) {
      if (task.background) continue;
      unfinished.add(task.conversationId);
      // It only waits for another agent's report, while its conversation goes on.
      if (task.kind !== MESSAGE_TASK) busy.add(task.conversationId);
    }
    const now = Date.now();
    const tasks = Object.values(graph.tasks)
      .map(toTaskInfo)
      .sort((a, b) => a.id - b.id)
      .map((task) => {
        const since = this.#seen.get(task.id) ?? now;
        this.#seen.set(task.id, since);
        const about = commandOf(task.id);
        return {
          ...task,
          since,
          ...(task.kind !== COMMAND_TASK || about === undefined
            ? {}
            : { about: about.replace(/\s+/g, " ").slice(0, 200) }),
        };
      });
    const live = new Set(tasks.map((task) => task.id));
    this.#old ??= live;
    for (const id of this.#seen.keys())
      if (!live.has(id)) this.#seen.delete(id);
    const activity: Activity = new Map();
    for (const task of tasks) {
      if (task.background || task.kind === MESSAGE_TASK) continue;
      const waiting =
        task.signals?.some((signal) => signal.startsWith(ASK_SIGNAL)) ?? false;
      const known = activity.get(task.conversationId);
      // Each step of an answer is a task of its own: the work began with the first of them, not with the one that runs.
      const begun = known ?? before.get(task.conversationId);
      activity.set(task.conversationId, {
        since: Math.min(begun?.since ?? now, task.since),
        waiting: (known?.waiting ?? false) || waiting,
        parked:
          known?.parked === true ||
          task.signals?.includes(WAIT_SIGNAL) === true,
      });
    }
    return { busy, unfinished, activity, tasks };
  }
}
