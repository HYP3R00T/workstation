// What `subagent` and `background_agent` share: making a child conversation owned by a task, and the task text a
// child gets. The tools differ in how long they wait and who
// owns the child, not in how a child is made.

import {
  type MessageReference,
  type Provenance,
  provenance,
} from "@workstation/protocol";
import { type Cast, configureChild, workers } from "../agents/use.ts";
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
  PROJECT_UPDATE_ENTRY,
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
 * (those that start more agents or ask the owner, which nobody would see in the child), cast as `cast` says.
 */
export async function createChild(
  tx: Tx,
  parentId: number,
  ownerTaskId: TaskId,
  remove: readonly ToolRegistration[],
  cast: Cast = {},
  checkout?: Checkout,
): Promise<ConversationId> {
  const created = await tx.createConversation({
    ownership: { kind: "task", taskId: ownerTaskId },
  });
  await configureChild(tx, parentId, created.id, remove, cast, checkout);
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
    // The owner's earlier words in the same thread of handoffs come first, then the latest, each a notice of its own.
    const quotes = [...(ownerRequest.earlier ?? []), ownerRequest].map(
      (request) =>
        envelope(
          provenance(
            {
              kind: "system",
              id: "owner-request-reference",
              conversationId: request.conversationId,
            },
            "notice",
          ),
          request.text,
        ),
    );
    return {
      content: [envelope(from, text), ...quotes].join("\n\n"),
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
  /**
   * The owner's words from earlier handoffs this one follows up, oldest first: "try again" carries the request it
   * retries, so the worker sees what was actually authorized.
   */
  earlier?: { conversationId: number; text: string; entryId?: number }[];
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

/**
 * Find the input before this exact tool call, so a later message cannot be substituted. It is the owner's own message,
 * or a handoff that Core gave a quote of the owner's request (an Athena delegation to a project coordinator, or a
 * project update that wakes Athena): Core copied that quote from the owner's stored entry, so it carries the owner's
 * words one hop further, never a model's paraphrase of them.
 */
export function ownerRequestOf(
  entries: readonly EntryRecord[],
  callId: string,
): OwnerRequest | undefined {
  let foundCall = false;
  for (const [index, entry] of entries.entries()) {
    for (const message of [...(entry.model ?? [])].reverse()) {
      if (message.role === "assistant" && !foundCall) {
        foundCall = message.content.some(
          (block) => block.type === "toolCall" && block.id === callId,
        );
      }
      if (message.role !== "user" || !foundCall) continue;
      if (entry.kind === PROJECT_UPDATE_ENTRY)
        return quotedRequest(
          (entry.data as { reference?: MessageReference } | undefined)
            ?.reference,
          undefined,
          entries.slice(index + 1),
        );
      if (entry.kind !== USER_ENTRY) return undefined;
      const data = entry.data as UserEntryData | undefined;
      const from = data?.from;
      if (
        from !== undefined &&
        from.source.kind === "agent" &&
        from.wake === "delegation"
      )
        return quotedRequest(
          from.reference,
          from.relatesTo,
          entries.slice(index + 1),
        );
      if (
        from?.source.kind !== "owner" ||
        from.trust !== "owner" ||
        from.wake !== "owner_message" ||
        typeof data?.text !== "string"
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

/**
 * The owner's request a handoff quotes, with the quotes of the handoffs it follows up (found in `older`, newest
 * first), oldest first. Undefined when the handoff carries no quote: an agent's words alone never stand in for the owner.
 */
function quotedRequest(
  reference: MessageReference | undefined,
  relatesTo: string | undefined,
  older: readonly EntryRecord[],
): OwnerRequest | undefined {
  if (reference === undefined) return undefined;
  const earlier: NonNullable<OwnerRequest["earlier"]> = [];
  const seen = new Set<number>([reference.entryId]);
  let next = relatesTo;
  for (let hops = 0; next !== undefined && hops < 10; hops++) {
    const handoff = next;
    next = undefined;
    for (const entry of older) {
      if (entry.kind !== USER_ENTRY) continue;
      const from = (entry.data as UserEntryData | undefined)?.from;
      if (from?.handoff !== handoff || from.source.kind !== "agent") continue;
      const quote = from.reference;
      if (quote !== undefined && !seen.has(quote.entryId)) {
        seen.add(quote.entryId);
        earlier.unshift({
          conversationId: quote.conversationId,
          text: quote.text,
          entryId: quote.entryId,
        });
      }
      next = from.relatesTo;
      break;
    }
  }
  return {
    conversationId: reference.conversationId,
    text: reference.text,
    entryId: reference.entryId,
    ...(earlier.length === 0 ? {} : { earlier }),
  };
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

/**
 * What a child's run tells the agent that started it: its answer, or that it stopped and why, with what it had
 * written by then, so a failed or cut-off run is never reported as a bare "no answer". `kept` says the child's
 * conversation stays, so the report can say it may be messaged to try again.
 */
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
