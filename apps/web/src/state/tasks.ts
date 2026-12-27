// The person's tasks and parked ideas, as Core says them on the app's stream. A press shows at once, and Core's answer
// settles it.
import type {
  ChangeTask,
  NewTask,
  TaskItem,
  TaskState,
} from "@workstation/protocol";
import { call } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

const items = createStore<readonly TaskItem[] | undefined>(undefined);

/** Undefined until Core has said. */
export const useTasks = items.use;

const brief = createStore<TaskState["brief"]>(undefined);

/** What the daily brief made of the day; undefined while there is none. */
export const useBrief = brief.use;

export function showTasks(next: TaskState): void {
  items.set(next.items);
  brief.set(next.brief);
}

/** Takes a suggested task into the list, or turns it down for good. */
export const answerSuggestion = (id: string, add: boolean) =>
  call("POST", `/api/tasks/suggestions/${id}`, { add });

/** Shows `next` while `work` is on its way, and takes it back if that fails; resolves to the problem to show. */
async function ahead(
  next: (now: readonly TaskItem[]) => readonly TaskItem[],
  work: Promise<string | undefined>,
): Promise<string | undefined> {
  const before = items.get() ?? [];
  const mine = next(before);
  items.set(mine);
  const problem = await work;
  // Core may have said something newer.
  if (problem !== undefined && items.get() === mine) items.set(before);
  return problem;
}

export const addTask = (task: NewTask) => call("POST", "/api/tasks", task);

export const changeTask = (id: string, { done, ...patch }: ChangeTask) =>
  ahead(
    (now) =>
      now.map((item) => {
        if (item.id !== id) return item;
        const { done: was, ...rest } = item;
        const at = done === undefined ? was : done ? Date.now() : undefined;
        return {
          ...rest,
          ...(patch.kind === undefined ? {} : { kind: patch.kind }),
          ...(patch.text === undefined ? {} : { text: patch.text }),
          ...(at === undefined ? {} : { done: at }),
        };
      }),
    call("PATCH", `/api/tasks/${id}`, { done, ...patch }),
  );

export const forgetTask = (id: string) =>
  ahead(
    (now) => now.filter((item) => item.id !== id),
    call("DELETE", `/api/tasks/${id}`),
  );
