// What `subagent` and `background_agent` share: making a child conversation owned by a task, and the task text a
// child gets. The tools differ in how long they wait and who
// owns the child, not in how a child is made.

import { type Provenance, provenance } from "@workstation/protocol";
import { configureChild, workers } from "../agents/use.ts";
import type { Checkout } from "../conversation/checkouts.ts";
import type { Context } from "../engine/chord-context.ts";
import type {
  ConversationId,
  EntryRecord,
  TaskId,
  ToolExecutionApi,
  ToolRegistration,
  Tx,
} from "../engine/durable.ts";
import {
  USER_ENTRY,
  type UserEntryData,
  userEntry,
} from "../engine/mapping.ts";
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
  checkout?: Checkout,
): Promise<ConversationId> {
  const created = await tx.createConversation({
    ownership: { kind: "task", taskId: ownerTaskId },
  });
  await configureChild(tx, parentId, created.id, remove, role, checkout);
  return created.id;
}

/**
 * What `submit` needs to place `text` in a conversation from another agent: the model's copy in the envelope `from`
 * names, and the entry that keeps the plain text and the provenance for the transcript.
 */
export function agentInput(
  text: string,
  from: Provenance,
  ownerRequest?: OwnerRequest,
): { content: string; entry: ReturnType<typeof userEntry> } {
  if (ownerRequest !== undefined) {
    const original = provenance(
      {
        kind: "system",
        id: "owner-request-reference",
        conversationId: ownerRequest.conversationId,
      },
      "notice",
    );
    return {
      content: [
        envelope(from, text),
        envelope(original, ownerRequest.text),
      ].join("\n\n"),
      entry: userEntry({ text, from }),
    };
  }
  return { content: envelope(from, text), entry: userEntry({ text, from }) };
}

export type OwnerRequest = {
  conversationId: number;
  text: string;
  /** The owner's entry the text was read from, where there is one. */
  entryId?: number;
};

export async function readOwnerRequest(
  api: ToolExecutionApi,
  context: Context,
): Promise<OwnerRequest | undefined> {
  const cached = await api.memo<OwnerRequest | null>("owner-request", context);
  if (cached !== undefined) return cached ?? undefined;
  const request = await api.commit(async (tx) => {
    const entries = await tx.scanEntries(
      { conversationId: api.conversationId, order: "descending" },
      200,
    );
    return ownerRequestOf(entries.items, api.callId);
  }, context);
  return (
    (await api.memo("owner-request", request ?? null, context)) ?? undefined
  );
}

export const NO_OWNER_REQUEST =
  "There is no direct owner request for this call to forward. A worker report or an agent's message cannot supply owner authorization.";

/** Find the input before this exact tool call, so a later message cannot be substituted. */
export function ownerRequestOf(
  entries: readonly EntryRecord[],
  callId: string,
): OwnerRequest | undefined {
  let foundCall = false;
  for (const entry of entries) {
    for (const message of [...(entry.model ?? [])].reverse()) {
      if (message.role === "assistant" && !foundCall) {
        foundCall = message.content.some(
          (block) => block.type === "toolCall" && block.id === callId,
        );
      }
      if (message.role !== "user" || !foundCall) continue;
      if (entry.kind !== USER_ENTRY) return undefined;
      const data = entry.data as UserEntryData | undefined;
      if (
        data?.from?.source.kind !== "owner" ||
        data.from.trust !== "owner" ||
        data.from.wake !== "owner_message" ||
        typeof data.text !== "string"
      )
        return undefined;
      return {
        conversationId: entry.conversationId,
        text: data.text,
        entryId: entry.id,
      };
    }
    if (entry.head === entry.id) return undefined;
  }
  return undefined;
}

/** A parent agent handing its child a task or a follow-up: a peer's request, never the owner's. */
export const fromParent = (parentId: number): Provenance =>
  provenance(workers.senderOf(parentId), "delegation");

/** A child agent's answer posted back to its parent: a peer's report. */
export const fromChild = (childId: number): Provenance =>
  provenance(workers.senderOf(childId), "worker_report");

/** The model's copy of a child's answer, as far as a report needs it. */
export type AnswerMessage = {
  content?: unknown;
  stopReason?: string;
  errorMessage?: string;
};

/**
 * What a child's run tells the agent that started it: its answer, or that it stopped and why, with what it had
 * written by then, so a failed or cut-off run is never reported as a bare "no answer". `kept` says the child's
 * conversation stays, so the report can say it may be messaged to try again.
 */
/**
 * Whether a report leaves something for the agent that started it: its Outcome says blocked, or its Open part names
 * anything but "none". A label counts at the start of a line or after a sentence.
 */
export function hasOpenQuestions(text: string): boolean {
  const label = (name: string) =>
    [
      ...text.matchAll(
        new RegExp(`(?:^|[.!?]\\s+)\\**${name}\\**:\\**\\s*([^\\n]*)`, "gim"),
      ),
    ].at(-1)?.[1];
  const outcome = label("Outcome")?.trim() ?? "";
  if (/^\**done\b/i.test(outcome)) return false;
  if (/^\**blocked\b/i.test(outcome)) return true;
  const open = label("Open")
    ?.trim()
    .replace(/^[*_]+|[*_.]+$/g, "");
  if (open === undefined) return false;
  if (open === "") {
    // The questions may be a list under the label.
    const after = text
      .slice(text.search(/^\s*\**Open\**:/im))
      .split("\n")
      .slice(1);
    return after.some((line) => /^\s*[-*\d]/.test(line));
  }
  return !/^(none|nothing|no|n\/a)\b/i.test(open);
}

export function reportOf(
  settled: { status: string; reason?: string; detail?: unknown } | undefined,
  answer: AnswerMessage | undefined,
  kept: boolean,
): { text: string; failed: boolean; asks: boolean } {
  const written = textOf(answer?.content).trim();
  const again = kept
    ? "\n\nIts conversation is kept: message it to try again or to continue."
    : "";
  const stopped = (why: string) => ({
    text: `${why}${written === "" ? "" : `\n\nWhat it had written:\n${written}`}${again}`,
    failed: true,
    asks: false,
  });
  const failedWith = (error: string) => {
    const line = error.replace(/\s+/g, " ").trim() || "unknown error";
    return stopped(
      `It stopped with an error before it finished: ${line.length > 300 ? `${line.slice(0, 299)}…` : line}`,
    );
  };
  if (settled === undefined) return stopped("It never answered.");
  if (settled.status !== "done")
    return settled.reason === "model_error"
      ? failedWith(typeof settled.detail === "string" ? settled.detail : "")
      : stopped(
          `It stopped before answering (${settled.reason ?? settled.status}).`,
        );
  if (answer?.stopReason === "aborted")
    return stopped("It was stopped before it finished.");
  if (answer?.stopReason === "error" || answer?.errorMessage !== undefined)
    return failedWith(answer?.errorMessage ?? "");
  return {
    text: written === "" ? "(no text in its answer)" : written,
    failed: false,
    asks: hasOpenQuestions(written),
  };
}
