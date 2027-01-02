// Durable's entries and live document, mapped to the protocol's items and live state.

import {
  type AssistantBlock,
  CARD_TOOL,
  type CardAnswer,
  type Item,
  type Live,
  type Provenance,
  provenance,
  RunStep,
  type StudioSelection,
  type Text,
  type Usage,
  type UsageSummary,
} from "@workstation/protocol";
import { unwrap } from "../../base/provenance/envelope.ts";
import type { Usage as PiUsage } from "./ai.ts";
import type { JsonValue } from "./chord-json.ts";
import type {
  EntryRecord,
  InboxState,
  LiveState,
  ToolDiagnostic,
  UsageState,
} from "./durable.ts";

/**
 * The entry kind every message Core places is stored as. Its data keeps the text as written (without the envelope the
 * model gets), the client ID when a client sent it, and its provenance. Entries stored before provenance have none:
 * they were the owner's.
 */
export const USER_ENTRY = "workstation.user";
export const PROJECT_UPDATE_ENTRY = "workstation.project-update";
/** A passive notice in a coordinator's conversation: the owner answered a question it asked for a worker. */
export const QUESTION_ANSWER_ENTRY = "workstation.question-answer";
/** From here on the model is sent a short account of the talk before, as another program answered until then. */
export const ACCOUNT_ENTRY = "workstation.account";
/** A summary was asked for and none was written, but the program's own session goes on from a shorter account. */
export const SHORTER_ENTRY = "workstation.shorter";
/** What the model sees in place of everything before them. */
const STARTS_ANEW = new Set(["pi.compaction", "pi.reset", ACCOUNT_ENTRY]);
export type UserEntryData = {
  text: string;
  clientId?: string;
  from?: Provenance;
  /** Where the files it carried are kept. */
  files?: string[];
  /** The card it answers. */
  card?: CardAnswer;
  /** What was selected in a studio. */
  selection?: StudioSelection;
};

/** The entry a message is stored as, its data plain JSON (Durable keeps no `undefined`). */
export function userEntry(data: UserEntryData): {
  kind: typeof USER_ENTRY;
  data: JsonValue;
} {
  return { kind: USER_ENTRY, data: JSON.parse(JSON.stringify(data)) };
}

/** A plain `pi.user` entry is never the owner's: Core places the owner's as `USER_ENTRY`. It reads as Core's. */
const UNTAGGED_INPUT: Provenance = provenance({ kind: "system" }, "notice");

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

/** The steps in a call's details, when its tool is made of steps. */
function stepsIn(details: unknown): RunStep[] | undefined {
  const steps = (details as { steps?: unknown } | null | undefined)?.steps;
  const parsed = RunStep.array().safeParse(steps);
  return parsed.success ? parsed.data : undefined;
}

/** Those of a running call, with the conversation of the agent that works on one now. */
function liveSteps(
  { callId, details }: { callId: string; details?: unknown },
  nested: LiveState["nestedTools"],
): { steps?: RunStep[] } {
  const steps = stepsIn(details)?.map((step) => {
    const slot = nested?.find(
      (item) => item.callId === `${callId}/${step.call}`,
    );
    const child = (slot?.details as { conversationId?: unknown } | undefined)
      ?.conversationId;
    return typeof child === "number"
      ? { ...step, conversationId: child }
      : step;
  });
  return steps === undefined ? {} : { steps };
}

type Message = NonNullable<EntryRecord["model"]>[number] | undefined;
type Shown<Kind extends Item["kind"]> = Extract<Item, { kind: Kind }>;

/** Maps one entry, or returns undefined for entries clients do not show. `full` leaves long texts whole. */
export function toItem(entry: EntryRecord, full = false): Item | undefined {
  if (entry.kind === "pi.system") return undefined;
  const limits: Limits = full ? NO_LIMITS : PREVIEW_CHARS;
  const message = entry.model?.[0];
  return known(entry, message, limits) ?? otherNote(entry, message, limits);
}

/** The entries with a form of their own; undefined for others, and for one that holds nothing it should. */
function known(
  entry: EntryRecord,
  message: Message,
  limits: Limits,
): Item | undefined {
  switch (entry.kind) {
    case PROJECT_UPDATE_ENTRY:
      return projectUpdate(entry);
    case QUESTION_ANSWER_ENTRY: {
      const text = (entry.data as { text?: unknown } | undefined)?.text;
      return typeof text === "string"
        ? { kind: "note", id: entry.id, entryKind: entry.kind, text }
        : undefined;
    }
    case USER_ENTRY:
      return userItem(entry, message, limits);
    case "pi.user":
      return {
        kind: "user",
        id: entry.id,
        text: clip(
          message ? unwrap(textOf(message.content as Content)) : "",
          limits.text,
        ),
        from: UNTAGGED_INPUT,
      };
    case "pi.assistant":
      return assistantItem(entry, message, limits);
    case "pi.tool-result":
      return resultItem(entry, message, limits);
    default:
      return undefined;
  }
}

function projectUpdate(entry: EntryRecord): Shown<"note"> | undefined {
  const data = entry.data as
    | (NonNullable<Shown<"note">["projectUpdate"]> & { reference?: unknown })
    | undefined;
  if (data === undefined) return undefined;
  // The owner's quote rides along for Athena's next step; the transcript shows the update alone.
  const { reference: _reference, ...update } = data;
  return {
    kind: "note",
    id: entry.id,
    entryKind: entry.kind,
    text: update.summary,
    projectUpdate: update,
  };
}

/** What someone wrote in Workstation: the text as they wrote it, with what came along. */
function userItem(
  entry: EntryRecord,
  message: Message,
  limits: Limits,
): Shown<"user"> {
  const data = entry.data as UserEntryData | undefined;
  const text =
    data?.text ?? (message?.role === "user" ? textOf(message.content) : "");
  return {
    kind: "user",
    id: entry.id,
    text: clip(text, limits.text),
    ...(data?.clientId === undefined ? {} : { clientId: data.clientId }),
    ...imageCount(message?.content),
    ...(data?.from === undefined ? {} : { from: data.from }),
    ...(data?.files === undefined ? {} : { files: data.files }),
    ...(data?.card === undefined ? {} : { card: data.card }),
    ...(data?.selection === undefined ? {} : { selection: data.selection }),
  };
}

function assistantItem(
  entry: EntryRecord,
  message: Message,
  limits: Limits,
): Shown<"assistant"> | undefined {
  if (message?.role !== "assistant") return undefined;
  const blocks: AssistantBlock[] = [];
  for (const block of message.content) {
    if (block.type === "text")
      blocks.push({
        type: "text",
        text: clip(block.text, limits.text),
        ...phaseOf(block.textSignature),
      });
    else if (block.type === "thinking")
      blocks.push({
        type: "thinking",
        text: clip(block.thinking, limits.text),
      });
    else if (block.type === "toolCall")
      blocks.push({
        type: "toolCall",
        callId: block.id,
        name: block.name,
        arguments: clip(
          JSON.stringify(block.arguments, null, 2),
          // A card is drawn from its arguments, so they go out whole.
          block.name === CARD_TOOL ? undefined : limits.arguments,
        ),
      });
  }
  return {
    kind: "assistant",
    id: entry.id,
    blocks,
    stopReason: message.stopReason,
    ...(message.provider && message.model
      ? { model: { provider: message.provider, modelId: message.model } }
      : {}),
    ...(message.errorMessage === undefined
      ? {}
      : { error: message.errorMessage }),
    ...((message.usage?.totalTokens ?? 0) > 0
      ? { tokens: message.usage.totalTokens }
      : {}),
  };
}

function resultItem(
  entry: EntryRecord,
  message: Message,
  limits: Limits,
): Shown<"toolResult"> | undefined {
  if (message?.role !== "toolResult") return undefined;
  const diagnostics =
    (entry.data as { diagnostics?: ToolDiagnostic[] } | undefined)
      ?.diagnostics ?? [];
  const { durationMs } = message as { durationMs?: number };
  const { details } = message as { details?: unknown };
  const { conversationId: child, studioData: data } = (details ?? {}) as {
    conversationId?: unknown;
    studioData?: unknown;
  };
  const steps = stepsIn(details);
  let text = textOf(message.content as Content);
  // Durable ends the model's copy with the remarks rendered; they are shown apart.
  if (diagnostics.length > 0)
    text = text.replace(/\n?<harness>\n[\s\S]*<\/harness>$/, "");
  return {
    kind: "toolResult",
    id: entry.id,
    callId: message.toolCallId,
    name: message.toolName,
    isError: message.isError,
    output: clip(text, limits.output),
    ...(diagnostics.length === 0 ? {} : { diagnostics }),
    ...(durationMs === undefined ? {} : { durationMs }),
    ...(typeof child === "number" ? { conversationId: child } : {}),
    ...(steps === undefined ? {} : { steps }),
    ...(data === undefined ? {} : { data }),
    ...imageCount(message.content),
  };
}

/** Any other entry, as a line that says what happened. */
function otherNote(
  entry: EntryRecord,
  message: Message,
  limits: Limits,
): Shown<"note"> {
  const said =
    STARTS_ANEW.has(entry.kind) && message?.role === "user"
      ? textOf(message.content as Content)
      : "";
  return {
    kind: "note",
    id: entry.id,
    entryKind: entry.kind,
    text: isOwnNote(entry)
      ? "The agent started afresh, from its own note."
      : noteText(entry.kind, said !== ""),
    ...(said === "" ? {} : { detail: clip(unwrap(said), limits.text) }),
  };
}

/** What a provider marked a text as, which Pi keeps in the text's signature. */
function phaseOf(signature: string | undefined): {
  phase?: "commentary" | "final_answer";
} {
  if (signature?.startsWith("{") !== true) return {};
  try {
    const { phase } = JSON.parse(signature) as { phase?: unknown };
    return phase === "commentary" || phase === "final_answer" ? { phase } : {};
  } catch {
    return {};
  }
}

/** Whether an entry is the note an agent went on from with `start_afresh`, rather than the owner's reset. */
export function isOwnNote(entry: EntryRecord): boolean {
  const message = entry.model?.[0];
  return (
    entry.kind === "pi.reset" &&
    message?.role === "user" &&
    textOf(message.content as Content).startsWith('<message from="agent" ')
  );
}

function noteText(kind: string, handoff = false): string {
  if (kind === "pi.reset")
    return handoff
      ? "The conversation context was reset, starting from a handoff note."
      : "The conversation context was reset.";
  if (kind === "pi.compaction") return "Older messages were summarized.";
  if (kind === ACCOUNT_ENTRY)
    return "Another program took over, from a short account of what was said.";
  if (kind === SHORTER_ENTRY)
    return "The agent goes on from a shorter account of what was said.";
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

export const ZERO_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: 0,
};

export function addUsage(sum: Usage, usage: PiUsage | Usage): Usage {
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

/** `a` less `b`, never below zero. */
export function subtractUsage(a: Usage, b: Usage): Usage {
  const less = (x: number, y: number) => Math.max(0, x - y);
  return {
    input: less(a.input, b.input),
    output: less(a.output, b.output),
    cacheRead: less(a.cacheRead, b.cacheRead),
    cacheWrite: less(a.cacheWrite, b.cacheWrite),
    totalTokens: less(a.totalTokens, b.totalTokens),
    cost: less(a.cost, b.cost),
  };
}

/** Durable's usage buckets as totals per model and tool, and overall; undefined when nothing was spent. */
export function toUsage(
  state: Readonly<UsageState> | undefined,
): UsageSummary | undefined {
  if (state === undefined) return undefined;
  let total = ZERO_USAGE;
  const bucket = (from: Readonly<Record<string, unknown>>) => {
    const out: Record<string, Usage> = {};
    for (const [key, value] of Object.entries(from)) {
      const usage = addUsage(ZERO_USAGE, value as PiUsage);
      out[key] = usage;
      total = addUsage(total, usage);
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
    const tagged = item.entry?.kind === USER_ENTRY;
    const data = tagged
      ? (item.entry?.data as UserEntryData | undefined)
      : undefined;
    const from = tagged ? data?.from : UNTAGGED_INPUT;
    queued.push({
      submissionId: item.id,
      text: data?.text ?? textOf(item.content as Content),
      ...(data?.clientId === undefined ? {} : { clientId: data.clientId }),
      mode: item.mode,
      ...((data?.files?.length ?? 0) > 0 ||
      data?.selection !== undefined ||
      (Array.isArray(item.content) &&
        item.content.some(({ type }) => type === "image"))
        ? { carries: true }
        : {}),
      ...(from === undefined ? {} : { from }),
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
      ...liveSteps(tool, live?.nestedTools),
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
