// Durable's entries and live document, mapped to the protocol's items and live state.
import type { Usage as PiUsage } from "@earendil-works/pi-ai";
import type {
  EntryRecord,
  InboxState,
  LiveState,
  ToolDiagnostic,
  UsageState,
} from "@earendil-works/pi-durable";
import type {
  AssistantBlock,
  Item,
  Live,
  Text,
  Usage,
  UsageSummary,
} from "@workstation/protocol";
import {
  CHECK_ENTRY,
  CHECK_INPUT,
  type CheckEntryData,
  type CheckInputData,
  MAX_CHECK_ATTEMPTS,
} from "../tools/checks.ts";

/** The entry kind a message sent from a client is placed as. Its data keeps the client ID. */
export const USER_ENTRY = "workstation.user";
export type UserEntryData = { text: string; clientId: string };

/** How much of a long text goes out with a page or an event; the rest comes from `GET /api/messages/:id`. */
export const PREVIEW_CHARS = {
  output: 2_000,
  text: 20_000,
  arguments: 2_000,
  liveOutput: 2_000,
} as const;

/** `{ images }` when a message's content holds images, for a client to fetch one by one. */
function imageCount(content: unknown): { images?: number } {
  if (!Array.isArray(content)) return {};
  const images = content.filter(
    (block: { type?: string }) => block.type === "image",
  ).length;
  return images === 0 ? {} : { images };
}

export function clip(
  text: string,
  max: number | undefined,
  from: "head" | "tail" = "head",
): Text {
  if (max === undefined || text.length <= max)
    return { text, truncated: false, length: text.length };
  return {
    text: from === "head" ? text.slice(0, max) : text.slice(text.length - max),
    truncated: true,
    length: text.length,
  };
}

type Content = string | readonly { type: string; text?: string }[];
const textOf = (content: Content): string =>
  typeof content === "string"
    ? content
    : content
        .map((block) => (block.type === "text" ? (block.text ?? "") : ""))
        .join("");

type Limits = { output?: number; text?: number; arguments?: number };
const NO_LIMITS: Limits = {};

/** Maps one entry, or returns undefined for entries clients do not show. `full` leaves long texts whole. */
export function toItem(entry: EntryRecord, full = false): Item | undefined {
  const limits: Limits = full ? NO_LIMITS : PREVIEW_CHARS;
  const message = entry.model?.[0];
  switch (entry.kind) {
    case "pi.system":
      return undefined;
    case USER_ENTRY: {
      const data = entry.data as UserEntryData | undefined;
      const text =
        data?.text ?? (message?.role === "user" ? textOf(message.content) : "");
      return {
        kind: "user",
        id: entry.id,
        text: clip(text, limits.text),
        ...(data?.clientId === undefined ? {} : { clientId: data.clientId }),
        ...imageCount(message?.content),
      };
    }
    case "pi.user":
      return {
        kind: "user",
        id: entry.id,
        text: clip(
          message ? textOf(message.content as Content) : "",
          limits.text,
        ),
      };
    case "pi.assistant": {
      if (message?.role !== "assistant") break;
      const blocks: AssistantBlock[] = [];
      for (const block of message.content) {
        if (block.type === "text")
          blocks.push({ type: "text", text: clip(block.text, limits.text) });
        else if (block.type === "thinking")
          blocks.push({
            type: "thinking",
            text: clip(block.thinking, limits.text),
          });
        else if (block.type === "toolCall") {
          blocks.push({
            type: "toolCall",
            callId: block.id,
            name: block.name,
            arguments: clip(
              JSON.stringify(block.arguments, null, 2),
              limits.arguments,
            ),
          });
        }
      }
      return {
        kind: "assistant",
        id: entry.id,
        blocks,
        stopReason: message.stopReason,
        ...(message.errorMessage === undefined
          ? {}
          : { error: message.errorMessage }),
      };
    }
    case "pi.tool-result": {
      if (message?.role !== "toolResult") break;
      const diagnostics = (
        entry.data as { diagnostics?: ToolDiagnostic[] } | undefined
      )?.diagnostics;
      const durationMs = (message as { durationMs?: number }).durationMs;
      const child = (message as { details?: { conversationId?: unknown } })
        .details?.conversationId;
      let text = textOf(message.content as Content);
      // Durable ends the model's copy with the remarks rendered; they are shown apart.
      if (diagnostics !== undefined && diagnostics.length > 0)
        text = text.replace(/\n?<harness>\n[\s\S]*<\/harness>$/, "");
      return {
        kind: "toolResult",
        id: entry.id,
        callId: message.toolCallId,
        name: message.toolName,
        isError: message.isError,
        output: clip(text, limits.output),
        ...(diagnostics === undefined || diagnostics.length === 0
          ? {}
          : { diagnostics }),
        ...(durationMs === undefined ? {} : { durationMs }),
        ...(typeof child === "number" ? { conversationId: child } : {}),
      };
    }
  }
  // A check after edits: whether it passed, with its output.
  if (entry.kind === CHECK_ENTRY) {
    const data = entry.data as CheckEntryData | undefined;
    return {
      kind: "note",
      id: entry.id,
      entryKind: entry.kind,
      text: data?.ok
        ? `Check passed: ${data.command}`
        : `Check failed: ${data?.command ?? ""} (exit code ${data?.exitCode ?? "none"})`,
      ...(data === undefined || data.output.trim() === ""
        ? {}
        : { detail: clip(data.output, limits.text, "tail") }),
    };
  }
  if (entry.kind === CHECK_INPUT) {
    const data = entry.data as CheckInputData | undefined;
    return {
      kind: "note",
      id: entry.id,
      entryKind: entry.kind,
      text: `Sent the failed check to the agent to fix (attempt ${data?.attempt ?? 1} of ${MAX_CHECK_ATTEMPTS}).`,
    };
  }
  // A compaction's summary and a reset's handoff note are what the model sees from there on.
  const said =
    (entry.kind === "pi.compaction" || entry.kind === "pi.reset") &&
    message?.role === "user"
      ? textOf(message.content as Content)
      : "";
  return {
    kind: "note",
    id: entry.id,
    entryKind: entry.kind,
    text: noteText(entry.kind, said !== ""),
    ...(said === "" ? {} : { detail: clip(said, limits.text) }),
  };
}

function noteText(kind: string, handoff = false): string {
  if (kind === "pi.reset")
    return handoff
      ? "The conversation context was reset, starting from a handoff note."
      : "The conversation context was reset.";
  if (kind === "pi.compaction") return "Older messages were summarized.";
  return `Entry of kind ${kind}.`;
}

/** The generation's partial answer: its text blocks joined. */
export function liveText(
  live: LiveState | undefined,
): { generation: string; text: string } | undefined {
  const generation = live?.generation;
  const run = live?.run;
  if (generation === undefined || run === undefined) return undefined;
  const content = generation.message?.content ?? [];
  const text = content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("");
  return { generation: `${run.taskId}:${generation.attempt}`, text };
}

const ZERO: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: 0,
};

function add(sum: Usage, usage: PiUsage | Usage): Usage {
  return {
    input: sum.input + usage.input,
    output: sum.output + usage.output,
    cacheRead: sum.cacheRead + usage.cacheRead,
    cacheWrite: sum.cacheWrite + usage.cacheWrite,
    totalTokens: sum.totalTokens + usage.totalTokens,
    cost:
      sum.cost +
      (typeof usage.cost === "number" ? usage.cost : usage.cost.total),
  };
}

/** Durable's usage buckets as totals per model and tool, and overall; undefined when nothing was spent. */
export function toUsage(
  state: Readonly<UsageState> | undefined,
): UsageSummary | undefined {
  if (state === undefined) return undefined;
  let total = ZERO;
  const bucket = (from: Readonly<Record<string, unknown>>) => {
    const out: Record<string, Usage> = {};
    for (const [key, value] of Object.entries(from)) {
      const usage = add(ZERO, value as PiUsage);
      out[key] = usage;
      total = add(total, usage);
    }
    return out;
  };
  const models = bucket(state.models);
  const tools = bucket(state.tools);
  if (Object.keys(models).length + Object.keys(tools).length === 0)
    return undefined;
  return { total, models, tools };
}

export function toLive(
  live: LiveState | undefined,
  inbox: InboxState | undefined,
  usage?: UsageState,
): Live {
  const generation = live?.generation;
  const run = live?.run;
  const queued: Live["queued"] = [];
  for (const item of inbox?.items ?? []) {
    if (item.mode === "write") continue;
    const data =
      item.entry?.kind === USER_ENTRY
        ? (item.entry.data as UserEntryData | undefined)
        : undefined;
    queued.push({
      submissionId: item.id,
      text: data?.text ?? textOf(item.content as Content),
      ...(data?.clientId === undefined ? {} : { clientId: data.clientId }),
      mode: item.mode,
    });
  }
  const spent = toUsage(usage);
  const compactions: NonNullable<Live["compactions"]> = [];
  for (const compaction of live?.compactions ?? []) {
    compactions.push({
      trigger: compaction.trigger,
      blocking: compaction.blocking,
      attempt: compaction.attempt,
      ...(compaction.retry === undefined
        ? {}
        : {
            retryAt: compaction.retry.at,
            retryError: compaction.retry.error,
          }),
    });
  }
  return {
    busy: run !== undefined,
    ...(generation === undefined || run === undefined
      ? {}
      : {
          generation: {
            id: `${run.taskId}:${generation.attempt}`,
            attempt: generation.attempt,
            ...(generation.retry === undefined
              ? {}
              : {
                  retryAt: generation.retry.at,
                  retryError: generation.retry.error,
                }),
          },
        }),
    tools: (live?.tools ?? []).map((tool) => ({
      callId: tool.callId,
      name: tool.name,
      status: tool.status,
      ...(tool.output === undefined
        ? {}
        : { output: clip(tool.output, PREVIEW_CHARS.liveOutput, "tail") }),
    })),
    queued,
    ...(live?.runFailure === undefined
      ? {}
      : {
          failure: {
            reason: live.runFailure.reason,
            ...(live.runFailure.detail === undefined
              ? {}
              : { detail: live.runFailure.detail }),
          },
        }),
    ...(run === undefined ? {} : { turns: run.turns }),
    ...(compactions.length === 0 ? {} : { compactions }),
    ...(live?.compactionFailure === undefined
      ? {}
      : {
          compactionFailure: {
            trigger: live.compactionFailure.trigger,
            error: live.compactionFailure.error,
          },
        }),
    ...(spent === undefined ? {} : { usage: spent }),
  };
}
