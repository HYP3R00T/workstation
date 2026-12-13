// What `subagent` and `background_agent` share: making a child conversation owned by a task, and the task text a
// child gets. The tools differ in how long they wait and who
// owns the child, not in how a child is made.

import { configureChild } from "../agents/use.ts";
import type {
  ConversationId,
  TaskId,
  ToolRegistration,
  Tx,
} from "../engine/durable.ts";
import { prompts } from "../prompts/registry.ts";

/** The text of a message's content blocks. */
export const textOf = (content: unknown): string =>
  Array.isArray(content)
    ? content
        .map((block: { type?: string; text?: string }) =>
          block.type === "text" ? (block.text ?? "") : "",
        )
        .join("")
    : typeof content === "string"
      ? content
      : "";

/** The task as the child gets it: after the fixed preface, or in its `{task}`. */
export function withPreface(task: string): string {
  const preface = prompts.text("subagent.preface", { task }).trim();
  if (preface === "") return task;
  return prompts.text("subagent.preface").includes("{task}")
    ? preface
    : `${preface}\n\n${task}`;
}

/**
 * A new child conversation owned by `ownerTaskId`: a copy of the parent's agent without the tools in `remove`
 * (those that start more agents or ask the owner, which nobody would see in the child), playing `role` when given.
 */
export async function createChild(
  tx: Tx,
  parentId: number,
  ownerTaskId: TaskId,
  remove: readonly ToolRegistration[],
  role?: string,
): Promise<ConversationId> {
  const created = await tx.createConversation({
    ownership: { kind: "task", taskId: ownerTaskId },
  });
  await configureChild(tx, parentId, created.id, remove, role);
  return created.id;
}
