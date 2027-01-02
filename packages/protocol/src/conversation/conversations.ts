// Conversations in the lists, and what a client asks of one: create, change, send, fork, summarize and reset.

import { z } from "zod";
import { ConversationId, EntryNumber, Instructions, Name } from "../base.ts";
import { AnswerLength, ModelControls, ModelRef } from "../models/models.ts";
import { Attachments, SendMode, saysSomething } from "./transcript.ts";

/** The model and thinking level a new conversation would start with, and what that model offers. */
export const StartsWith = z.object({
  model: ModelRef,
  thinkingLevel: z.string(),
  thinkingLevels: z.array(z.string()),
  controls: ModelControls.optional(),
});

export type StartsWith = z.infer<typeof StartsWith>;

/** A conversation: in a section of a project, or on its own. The coordinator is on its own too. */
export const ConversationInfo = z.object({
  id: ConversationId,
  /** Absent for a conversation outside every project, and for the coordinator. */
  sectionId: z.string().optional(),
  /** The project this conversation coordinates: it only delegates to workers. */
  coordinatorOf: z.string().optional(),
  /** The coordinator conversation that delegated this one: a worker, listed in its project among the ordinary conversations. */
  workerOf: z.number().int().optional(),
  /** The conversation whose agent last handed it work (the coordinator's `admin_delegate`), for that one's worker tray. */
  delegatedBy: z.number().int().optional(),
  /** Pinned by the owner: listed under Pinned above the projects. */
  pinned: z.boolean().optional(),
  /** A side chat beside this conversation: it answers about the work there and changes nothing. */
  sideOf: z.number().int().positive().optional(),
  /** Archived by the owner: left out of the lists and the Board until restored, or until new work is sent to it. */
  archived: z.boolean().optional(),
  /** When it was archived, in milliseconds since the epoch: archived conversations are deleted after Preferences' days. */
  archivedAt: z.number().optional(),
  title: z.string(),
  createdAt: z.number(),
  /** The last time a message was sent in it. */
  updatedAt: z.number(),
  /** It is answering now. */
  busy: z.boolean(),
  /** While busy: when its current work started, in milliseconds since the epoch (since Core started, for older work). */
  busySince: z.number().optional(),
  /** While busy: it is parked on a question for the owner (`ask_human`, or an admin step waiting for approval). */
  waiting: z.boolean().optional(),
  /** What it handed out that goes on while it is free itself, where those agents have no conversation of their own. */
  helpers: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        since: z.number(),
        /** For an agent, whose steps can be read: the call that started it. */
        step: z.string().optional(),
      }),
    )
    .optional(),
  /** A worker that waits for others to end before it starts: only so many run at once. */
  queued: z.boolean().optional(),
  /** While queued: agents and studios use too much memory for it to start now. */
  waitsForMemory: z.boolean().optional(),
  /** While waiting: every question it waits on is set aside for later, so it does not count as needing the owner. */
  parked: z.boolean().optional(),
  /** Why its last run ended without an answer, until the next run starts. A stop is `stopped` instead. */
  failure: z.string().optional(),
  /** Its last run was stopped before it answered, until the next run starts. */
  stopped: z.boolean().optional(),
  /** Its newest finished answer since Core started: when it ended, and how it begins, in one plain line. */
  lastAnswer: z
    .object({
      at: z.number(),
      text: z.string(),
      /** No news for the owner: another agent is told and goes on from it, or work handed out for it still runs. */
      quiet: z.boolean().optional(),
      /** A schedule's, and not for the owner: it found nothing, or Athena is told. Not even marked as unread. */
      nothing: z.boolean().optional(),
    })
    .optional(),
  /** A worker whose last report left questions for the agent that started it, until it is sent more work. */
  asking: z.boolean().optional(),
  /** The dev worktree and branch a worker works in, when its project has Dev worktree on. */
  checkout: z
    .object({
      path: z.string(),
      branch: z.string(),
      /** What was brought to it and run there when it was new. */
      ready: z.string().optional(),
    })
    .optional(),
  /**
   * A conversation outside every project: its own folder under the Workstation folder, with `outputs/` and `scratch/`.
   * `DELETE /api/conversations/:id?files=1` removes it with the conversation.
   */
  folder: z.string().optional(),
  /** The model this conversation answers with: its own, set when it was created from the default for new ones. */
  model: ModelRef,
  /** How hard its model thinks, clamped to `thinkingLevels`. */
  thinkingLevel: z.string(),
  /** The thinking levels its model supports, least first; just "off" for a model that does not think. */
  thinkingLevels: z.array(z.string()),
  /** OpenAI's priority processing (the model picker's Fast switch), on OpenAI and ChatGPT sign-ins: faster, uses more of the plan. */
  fast: z.boolean().optional(),
  /** How long the answers of a ChatGPT (Codex) sign-in's models are: its text verbosity. Absent: the provider's own. */
  answerLength: AnswerLength.optional(),
  /** Which of those its model has. */
  controls: ModelControls.optional(),
  /** The agent it became with `#name`, by name; `GET /api/conversations/:id/agent` says how it looks. */
  agent: z.string().optional(),
  /** The account of its model's provider chosen for it alone; absent where it follows the one in use. */
  account: z.string().optional(),
  /** Its own limit on tool steps per answer, over the default; 0 is no limit. */
  maxTurns: z.number().int().nonnegative().optional(),
  /** Its own choice to summarize older messages when the context fills up, over the default. */
  autoCompaction: z.boolean().optional(),
  /** Its own compaction thresholds in tokens, each over the machine's (Advanced › Context). */
  compaction: z
    .object({
      reserveTokens: z.number().int().positive().optional(),
      keepRecentTokens: z.number().int().positive().optional(),
      backgroundTokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

export type ConversationInfo = z.infer<typeof ConversationInfo>;

export const CreateConversation = z.object({
  sectionId: z.string().min(1).optional(),
  title: Name.optional(),
  /** Sent as its first message, so a conversation is only kept once something is said in it. It may carry images and files. */
  message: z
    .object({
      clientId: z.uuid(),
      text: z.string().trim().max(100_000),
      ...Attachments.shape,
    })
    .refine(saysSomething, { message: "Write a message.", path: ["text"] })
    .optional(),
});

export type CreateConversation = z.infer<typeof CreateConversation>;

/** `PATCH /api/conversations/:id`: rename, move to another section (null: out of every project), pin or archive. */
export const UpdateConversation = z.object({
  title: Name.optional(),
  /** Its own instructions, after its project's and section's; empty removes them. */
  instructions: Instructions.optional(),
  sectionId: z.string().min(1).nullable().optional(),
  pinned: z.boolean().optional(),
  /** Archive (true) or restore (false). A conversation that is answering, or a coordinator, cannot be archived. */
  archived: z.boolean().optional(),
  /** The model picker's Fast switch. */
  fast: z.boolean().optional(),
  /** The model picker's Answer length; null: the provider's own. */
  answerLength: AnswerLength.nullable().optional(),
  /** The account of its model's provider that answers in it from now on; null: the one in use. */
  account: z.string().max(20).nullable().optional(),
});

export type UpdateConversation = z.infer<typeof UpdateConversation>;

/** `POST /api/conversations/:id/messages`. `clientId` makes the send idempotent: the same ID never runs twice. */
export const SendMessage = z
  .object({
    clientId: z.uuid(),
    text: z.string().trim().max(100_000),
    mode: SendMode.optional(),
    ...Attachments.shape,
    /** The owner's yes to what a hook asked about this message (a 428 answer). */
    confirmed: z.boolean().optional(),
  })
  .refine(saysSomething, { message: "Write a message.", path: ["text"] });

export type SendMessage = z.infer<typeof SendMessage>;

/** `POST /api/conversations/:id/compact`: summarize older messages now, with optional instructions for the summary. */
export const CompactRequest = z.object({
  instructions: z.string().trim().max(20_000).optional(),
});

export type CompactRequest = z.infer<typeof CompactRequest>;

/**
 * `POST /api/conversations/:id/reset`: start a new context. The model no longer sees older messages, which stay in the
 * transcript. With a handoff, the new context starts from that note.
 */
export const ResetRequest = z.object({
  handoff: z.string().trim().max(100_000).optional(),
});

export type ResetRequest = z.infer<typeof ResetRequest>;

/**
 * `POST /api/conversations/:id/fork`: a new conversation, in the same section, that has this one's messages up to and
 * including item `at` and goes on alone. With `message`, the fork starts before item `at`, a user message, and sends
 * this text in its place: editing a sent message. Answers the new conversation's `ConversationInfo`.
 */
export const ForkConversation = z.object({
  /** The message to fork at; a side chat may leave it out to take every message so far. */
  at: EntryNumber.optional(),
  /** A side chat: a throwaway conversation that knows this one, to ask about the work without interrupting it. */
  side: z.boolean().optional(),
  message: z
    .object({
      clientId: z.uuid(),
      text: z.string().trim().min(1).max(100_000),
    })
    .optional(),
});

export type ForkConversation = z.infer<typeof ForkConversation>;

/**
 * `PUT /api/conversations/:id/run`: this conversation's own run settings. `null` follows the defaults in Preferences
 * again. `maxTurns` 0 is no limit.
 */
export const RunOverrides = z.object({
  maxTurns: z.number().int().min(0).max(10_000).nullable().optional(),
  autoCompaction: z.boolean().nullable().optional(),
  /** Its own compaction thresholds; `null` on one follows the machine's again. */
  compaction: z
    .object({
      reserveTokens: z.number().int().min(1024).max(1_000_000).nullable(),
      keepRecentTokens: z.number().int().min(1024).max(1_000_000).nullable(),
      backgroundTokens: z.number().int().min(0).max(1_000_000).nullable(),
    })
    .partial()
    .optional(),
});

export type RunOverrides = z.infer<typeof RunOverrides>;

export const SendResult = z.object({
  submissionId: z.number().int().positive(),
  /** `queued` while a run is busy, `placed` once it is in the transcript, `done` or `unanswered` once settled. */
  status: z.string(),
});

export type SendResult = z.infer<typeof SendResult>;

/**
 * Whether a conversation is that of an agent which works for Athena, whose conversation is `athena`: a lasting one
 * outside every project, that she or the owner started. What its schedule finds goes to her.
 */
export const onTeam = (
  item: Pick<
    ConversationInfo,
    "agent" | "delegatedBy" | "sectionId" | "workerOf"
  >,
  athena: number | undefined,
): boolean =>
  item.agent !== undefined &&
  item.workerOf === undefined &&
  item.sectionId === undefined &&
  item.delegatedBy !== undefined &&
  item.delegatedBy === athena;
