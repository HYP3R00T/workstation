// A conversation as clients see it: its items, page by page, and what runs now.

import { z } from "zod";
import { StudioSelection } from "../apps/studios.ts";
import { EntryNumber, Text } from "../base.ts";
import { ModelRef } from "../models/models.ts";
import { UsageSummary } from "../models/usage.ts";
import { CardAnswer } from "./cards.ts";
import { Provenance } from "./provenance.ts";
import { AskQuestion } from "./questions.ts";

export const AssistantBlock = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("text"),
    text: Text,
    /** The provider's own mark: said on the way, or the answer. Most do not send one. */
    phase: z.enum(["commentary", "final_answer"]).optional(),
  }),
  z.object({ type: z.literal("thinking"), text: Text }),
  z.object({
    type: z.literal("toolCall"),
    callId: z.string(),
    name: z.string(),
    arguments: Text,
  }),
]);

export type AssistantBlock = z.infer<typeof AssistantBlock>;

/** One step of a tool made of steps, and how it stands. */
export const RunStep = z.object({
  name: z.string(),
  kind: z.enum(["agent", "command", "tool"]),
  /** `back`: it sent the work back to an earlier step. `asking`: it waits on the owner. */
  state: z.enum(["waiting", "working", "asking", "done", "back", "failed"]),
  /** How often it ran. */
  tries: z.number().int(),
  /** How long it worked, all its runs together. */
  ms: z.number().nonnegative().optional(),
  /** When what it does now began. */
  since: z.number().optional(),
  /** The call it makes now, as the running call's `<callId>/<call>`. */
  call: z.string().optional(),
  /** The conversation of the agent that does it. */
  conversationId: z.number().int().optional(),
});

export type RunStep = z.infer<typeof RunStep>;

/** One transcript item, mapped from one Durable entry. Entries that clients do not show (system prompts) are left out. */
export const Item = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("user"),
    id: EntryNumber,
    text: Text,
    /** The client ID the message was sent with, so a client can match its pending copy. */
    clientId: z.string().optional(),
    /** How many images it carries: `GET /api/conversations/:id/messages/:itemId/images/:n` serves each. */
    images: z.number().int().positive().optional(),
    /** The files it carried, where Core keeps them. */
    files: z.array(z.string()).optional(),
    /** The card it answers. */
    card: CardAnswer.optional(),
    selection: StudioSelection.optional(),
    /** Who sent it, how far it is trusted and why it woke the agent. Absent on messages stored before Core kept it: those were the owner's. */
    from: Provenance.optional(),
  }),
  z.object({
    kind: z.literal("assistant"),
    id: EntryNumber,
    blocks: z.array(AssistantBlock),
    /** `stop`, `toolUse`, `length`, `error` or `aborted`, as the provider reported it. */
    stopReason: z.string(),
    error: z.string().optional(),
    /** The model that wrote it. */
    model: ModelRef.optional(),
    /** What it spent. */
    tokens: z.number().int().positive().optional(),
    /** Wall-clock bounds of the Durable run that wrote this entry, when recorded. */
    workStartedAt: z.number().optional(),
    workFinishedAt: z.number().optional(),
  }),
  z.object({
    kind: z.literal("toolResult"),
    id: EntryNumber,
    callId: z.string(),
    name: z.string(),
    isError: z.boolean(),
    output: Text,
    /** Durable's remarks about the call, such as a cut output or a crash, apart from the output. */
    diagnostics: z
      .array(
        z.object({
          severity: z.enum(["info", "warn", "error"]),
          message: z.string(),
          code: z.string().optional(),
        }),
      )
      .optional(),
    /** How long it ran. */
    durationMs: z.number().nonnegative().optional(),
    /** The child conversation a subagent call ran in, when it recorded one. */
    conversationId: z.number().int().optional(),
    steps: z.array(RunStep).optional(),
    /** A studio tool's answer as data, for its card. */
    data: z.unknown().optional(),
    /** How many images it returned, served as a message's are. */
    images: z.number().int().positive().optional(),
  }),
  z.object({
    kind: z.literal("note"),
    id: EntryNumber,
    /** The Durable entry kind, such as `pi.reset` or `pi.compaction`. */
    entryKind: z.string(),
    /** A short milestone posted by a project coordinator to Athena. */
    projectUpdate: z
      .object({
        project: z.string(),
        conversationId: z.number().int().positive(),
        outcome: z.enum(["done", "blocked"]),
        task: z.string(),
        summary: z.string(),
        /** The Athena handoff it reports on, when there was one. */
        handoff: z.string().optional(),
      })
      .optional(),
    text: z.string(),
    /** What the model sees from here on: a compaction's summary, or a reset's handoff note. */
    detail: Text.optional(),
  }),
]);

export type Item = z.infer<typeof Item>;

export const LiveTool = z.object({
  callId: z.string(),
  name: z.string(),
  status: z.enum(["pending", "running", "sleeping", "waiting", "done"]),
  /** The tail of the running output. */
  output: Text.optional(),
  steps: z.array(RunStep).optional(),
});

export type LiveTool = z.infer<typeof LiveTool>;

/**
 * How a message sent while the agent works is placed: `followUp` (the default) waits for the answer and starts the next
 * one; `steer` joins the work after the current tool round. Either one starts an answer when the agent is idle.
 */
export const SendMode = z.enum(["followUp", "steer"]);

export type SendMode = z.infer<typeof SendMode>;

export const QueuedMessage = z.object({
  submissionId: z.number().int().positive(),
  text: z.string(),
  clientId: z.string().optional(),
  mode: SendMode.optional(),
  /** It has more than its text, such as a picture. */
  carries: z.boolean().optional(),
  /** Who sent it; absent means the owner. */
  from: Provenance.optional(),
});

export type QueuedMessage = z.infer<typeof QueuedMessage>;

/** What is happening now. The answer being written comes separately, in `text` events. */
export const Live = z.object({
  busy: z.boolean(),
  /** Present while the model is being asked. */
  generation: z
    .object({
      /** Opaque identity of this attempt. `text` events name it. */
      id: z.string(),
      attempt: z.number().int(),
      /** When a retry after a failure is due, in milliseconds since the epoch. */
      retryAt: z.number().optional(),
      retryError: z.string().optional(),
    })
    .optional(),
  tools: z.array(LiveTool),
  queued: z.array(QueuedMessage),
  /** Why the last run ended without an answer, until the next run starts. */
  failure: z
    .object({ reason: z.string(), detail: z.string().optional() })
    .optional(),
  /** Tool rounds the current answer has taken. */
  turns: z.number().int().nonnegative().optional(),
  /** Summaries of older messages being written; the conversation keeps working meanwhile. */
  compactions: z
    .array(
      z.object({
        /** `manual`, `threshold` (the context is filling up) or `overflow` (the provider refused a long context). */
        trigger: z.string(),
        /** The next request waits for it. */
        blocking: z.boolean(),
        attempt: z.number().int(),
        retryAt: z.number().optional(),
        retryError: z.string().optional(),
      }),
    )
    .optional(),
  /** The newest summary that failed, until one succeeds. */
  compactionFailure: z
    .object({ trigger: z.string(), error: z.string() })
    .optional(),
  /** What this conversation has spent so far, failed and stopped attempts included. */
  usage: UsageSummary.optional(),
  /** Questions waiting for the owner's answer; the answer waits with them. */
  asks: z
    .array(
      z.object({
        callId: z.string(),
        question: AskQuestion,
        /** Its `questionKey`, the same as in `Workspace.questions`. */
        key: z.string().optional(),
        /** The owner set it aside with Answer later: it still waits, unanswered. */
        saved: z.boolean().optional(),
      }),
    )
    .optional(),
});

export type Live = z.infer<typeof Live>;

/** The partial answer: `text` goes at `offset` of the generation's text. `offset` 0 replaces it. */
export const LiveText = z.object({
  generation: z.string(),
  offset: z.number().int().nonnegative(),
  text: z.string(),
});

export type LiveText = z.infer<typeof LiveText>;

/** A page of the transcript, oldest first. `before` is the cursor for the next older page; absent at the start. */
export const Page = z.object({
  items: z.array(Item),
  before: EntryNumber.optional(),
});

export type Page = z.infer<typeof Page>;

/** `GET /api/conversations/:id/helpers/:helper`: what an agent inside Claude Code did, first what it was asked. */
export const HelperPage = z.object({
  id: z.string(),
  title: z.string(),
  running: z.boolean(),
  /** When it began. */
  since: z.number(),
  items: z.array(Item),
});

export type HelperPage = z.infer<typeof HelperPage>;

/** An image sent with a message: base64, at most about 15 MB of it. Core fits it to the model before storing it. */
export const ImageAttachment = z.object({
  mimeType: z.enum([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/bmp",
  ]),
  data: z.base64().max(20_000_000),
});

export type ImageAttachment = z.infer<typeof ImageAttachment>;

/** Any other file sent with a message: Core keeps a copy in the conversation's folder. */
export const FileAttachment = z.object({
  name: z.string().min(1).max(255),
  data: z.base64(),
});

export type FileAttachment = z.infer<typeof FileAttachment>;

/** What a message can carry beside its text. */
export const Attachments = z.object({
  images: z.array(ImageAttachment).max(8).optional(),
  files: z.array(FileAttachment).max(8).optional(),
  card: CardAnswer.optional(),
  selection: StudioSelection.optional(),
});

export type Attachments = z.infer<typeof Attachments>;

/** A message needs words, a picture or a file. */
export const saysSomething = (message: Attachments & { text: string }) =>
  message.text !== "" ||
  (message.images?.length ?? 0) > 0 ||
  (message.files?.length ?? 0) > 0;

/** `GET /api/conversations/:id/messages?before=&limit=`. */
export const PageQuery = z.object({
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export type PageQuery = z.infer<typeof PageQuery>;
