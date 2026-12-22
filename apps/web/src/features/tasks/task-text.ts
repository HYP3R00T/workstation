// What a live task is and how it stands, in words.
import type { TaskInfo } from "@workstation/protocol";

const KIND: Record<string, string> = {
  "pi.generation": "Answer",
  "pi.tool": "Tool call",
  "pi.compaction": "Summary",
  "workstation.reminder": "Reminder",
  "workstation.repeating-reminder": "Repeating reminder",
  "workstation.agent": "Background agent",
  "workstation.agent-message": "Message to an agent",
};

/** Whether it sleeps until the owner answers its question. */
export function asksOwner(task: TaskInfo): boolean {
  return task.signals?.includes("workstation.ask-answer") === true;
}

export function label(task: TaskInfo): string {
  if (task.conversations.length > 0) return "Subagent";
  if (asksOwner(task)) return "Question for you";
  return KIND[task.kind] ?? task.kind;
}

export function state(task: TaskInfo): string {
  if (task.stopping) return "stopping";
  if (task.signals?.includes("pi.submission-settled")) return "waiting";
  if (task.status === "sleeping" && task.until !== undefined)
    return `until ${new Date(task.until).toLocaleTimeString()}`;
  return task.status;
}
