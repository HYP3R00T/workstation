// What `subagent` and `background_agent` share: making a child conversation owned by a task, and the task text a
// child gets. The tools differ in how long they wait and who
// owns the child, not in how a child is made.

import { type Provenance, provenance } from "@workstation/protocol";
import { configureChild, workers } from "../agents/use.ts";
import type {
  ConversationId,
  TaskId,
  ToolRegistration,
  Tx,
} from "../engine/durable.ts";
import { userEntry } from "../engine/mapping.ts";
import { prompts } from "../prompts/registry.ts";
import { envelope } from "../provenance/envelope.ts";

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

/**
 * What `submit` needs to place `text` in a conversation from another agent: the model's copy in the envelope `from`
 * names, and the entry that keeps the plain text and the provenance for the transcript.
 */
export function agentInput(
  text: string,
  from: Provenance,
): { content: string; entry: ReturnType<typeof userEntry> } {
  return { content: envelope(from, text), entry: userEntry({ text, from }) };
}

/** A parent agent handing its child a task or a follow-up: a peer's request, never the owner's. */
export const fromParent = (parentId: number): Provenance =>
  provenance(workers.senderOf(parentId), "delegation");

/** A child agent's answer posted back to its parent: a peer's report. */
export const fromChild = (childId: number): Provenance =>
  provenance(workers.senderOf(childId), "worker_report");
