// What both ways of starting an agent share: making a child conversation owned by a task, the text it gets, and the
// report it ends with.

import { type Provenance, provenance } from "@workstation/protocol";
import { prompts } from "../../../base/prompts/registry.ts";
import { envelope } from "../../../base/provenance/envelope.ts";
import type { Checkout } from "../../../computer/worktrees/checkouts.ts";
import type {
  ConversationId,
  TaskId,
  ToolRegistration,
  Tx,
} from "../../../models/engine/durable.ts";
import { userEntry } from "../../../models/engine/mapping.ts";
import { type Cast, configureChild, workers } from "../../agents/use.ts";
import type { OwnerRequest } from "./owner-request.ts";

/** The tools a child is left without: those that start more agents or ask the owner. tool.ts fills it. */
export const childLacks: { tools: readonly ToolRegistration[] } = { tools: [] };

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
 * What a worker is sent, with where it works when a whole path is in it: whoever writes a task knows the project by its
 * folder, and a worker would go there instead of to its own worktree.
 */
export function inItsPlace(text: string, childId: number): string {
  const place = workers.checkoutOf(childId)?.path;
  return place === undefined ||
    !/(^|[\s"'`(])~?\/[\w.-]/.test(text.replaceAll(place, ""))
    ? text
    : `${text}\n\n(You work in ${place}. A file named here in the project's own folder means the same file there.)`;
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
  /** The limit Core stopped it at, if it did. */
  limit?: string,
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
  if (
    limit !== undefined &&
    (settled.status !== "done" || answer?.stopReason === "aborted")
  )
    return stopped(limit);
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
