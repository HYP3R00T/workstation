// What the coordinator is up to, as its face shows it and as the line under its name says it. Each mood stands for
// something true: a task under way, a question for the owner, or how long ago they last came by.
import type { TaskInfo, Workspace } from "@workstation/protocol";
import type { FaceMood } from "@/components/faces/face-moods.ts";
import { doing, taskRows } from "@/features/conversation/tasks/task-text.ts";
import { createStore } from "@/lib/store.ts";
import { markState } from "@/state/conversations/run-state.ts";

/** Not opened for this long, it sleeps. */
export const SLEEPS_AFTER_MS = 24 * 60 * 60_000;

const SEEN_KEY = "workstation.coordinator.seen";

function storedVisit(): number | undefined {
  try {
    const at = Number(localStorage.getItem(SEEN_KEY));
    return at > 0 ? at : undefined;
  } catch {
    return undefined;
  }
}

/** When its conversation was last on screen in this browser. */
export const lastVisit = createStore<number | undefined>(storedVisit());

export function visited(): void {
  lastVisit.set(Date.now());
  try {
    localStorage.setItem(SEEN_KEY, String(lastVisit.get()));
  } catch {
    // Storage is full or blocked: known until the page reloads.
  }
}

export type Presence = {
  mood: FaceMood;
  /** In the words under its name. */
  line: string;
  /** Changes with each step of its work. */
  step?: string;
};

/** The step its answer is at: the newest task of its own, and what a question in it waits on. */
function stepOf(tasks: readonly TaskInfo[]): string {
  const row = taskRows(tasks).at(-1);
  return row === undefined ? "Working" : doing(row.says);
}

export function presenceOf(
  workspace: Workspace,
  {
    unread,
    visit,
    now,
  }: { unread: ReadonlySet<number>; visit: number | undefined; now: number },
): Presence {
  const id = workspace.coordinator;
  const own = workspace.conversations.find((item) => item.id === id);
  const rest: Presence = { mood: "calm", line: "Ask about any project" };
  if (own === undefined) return rest;
  const state = markState(workspace, own, unread);
  switch (state.kind) {
    case "working":
    case "queued": {
      const tasks = (workspace.tasks ?? []).filter(
        (task) => task.conversationId === id && !task.background,
      );
      return {
        mood: "working",
        line: stepOf(tasks),
        step: tasks.map((task) => `${task.id}${task.phase ?? ""}`).join(),
      };
    }
    case "waiting":
      return {
        mood: "asking",
        line:
          workspace.spending?.some((wait) =>
            wait.conversations.includes(id),
          ) === true
            ? "At a spending limit"
            : "Needs your answer",
      };
    case "parked":
      return { mood: "calm", line: "A question for later" };
    case "failed":
      return { mood: "failed", line: "Stopped by an error" };
    case "unread":
      return { mood: "pleased", line: "Finished, have a look" };
    case "idle": {
      const since = visit ?? own.updatedAt;
      const days = Math.floor((now - since) / SLEEPS_AFTER_MS);
      return days < 1
        ? rest
        : {
            mood: "asleep",
            line: `Asleep for ${days === 1 ? "a day" : `${days} days`}`,
          };
    }
  }
}
