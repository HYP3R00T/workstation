// What happens on the machine: live tasks, the Inbox, the activity log and Durable's reports.

import { z } from "zod";
import { ConversationId } from "../base.ts";

/** `GET /api/workspace`, and the `workspace` event whenever it changes. Lists are oldest first. */
/**
 * One live Durable task: an answer (`pi.run`), a model request, a tool call, a summary, or work of our own. Children
 * name their `owner`; a task that owns conversations, such as a subagent call, lists them.
 */
export const TaskInfo = z.object({
  id: z.number().int(),
  kind: z.string(),
  status: z.enum(["pending", "running", "waiting", "sleeping", "completing"]),
  phase: z.string().optional(),
  conversationId: ConversationId,
  owner: z.number().int().optional(),
  background: z.boolean(),
  /** Stop was asked for and is under way. */
  stopping: z.boolean(),
  conversations: z.array(ConversationId),
  /** When it sleeps: the time it wakes, in milliseconds since the epoch. */
  until: z.number().optional(),
  /** When it sleeps: the signals that wake it, such as `workstation.ask-answer` (a question for the owner). */
  signals: z.array(z.string()).optional(),
  /** When Core first saw it running, in milliseconds since the epoch (since Core started, for older tasks). */
  since: z.number().optional(),
  /** What it is about, such as the command a background command runs. */
  about: z.string().optional(),
});

export type TaskInfo = z.infer<typeof TaskInfo>;

/**
 * A failure Durable handled without failing a call, from its `onReport`: a hook that threw, a task crashes ended, a
 * task whose code is gone. `kind` is Durable's, such as `task_faulted` or `extension_error`.
 */
/**
 * Something that arrived without the owner asking: a worker's report, a schedule's run, later a studio's event. It
 * lands in a conversation; the inbox lists it until the owner reads it there.
 */
export const InboxItem = z.object({
  id: z.number().int(),
  at: z.number(),
  kind: z.enum(["worker_report", "schedule", "studio"]),
  /** The conversation it landed in. */
  conversationId: ConversationId,
  /** Who it is from: the worker's or the schedule's name. */
  title: z.string(),
  /** Its start, on one line. */
  text: z.string(),
  /** For a worker's report: it answered, it has questions, or it stopped without finishing. A schedule that keeps failing is `stopped`. */
  outcome: z.enum(["answered", "questions", "stopped"]).optional(),
  /** The schedule that keeps failing. */
  scheduleId: z.string().optional(),
  read: z.boolean().optional(),
});

export type InboxItem = z.infer<typeof InboxItem>;

/**
 * Whether what arrived is for Home and the daily brief too, not for the Inbox alone: what has questions or stopped, and
 * what came to Athena or a Lead itself. A worker's result is not: it lands with the one that started the worker, which
 * goes on from it. Nor is a run in a conversation of its own.
 */
export const isForHome = (
  {
    kind,
    outcome,
    conversationId,
  }: Pick<InboxItem, "conversationId" | "kind" | "outcome">,
  {
    coordinator,
    conversations,
  }: {
    coordinator: number;
    conversations: readonly {
      id: number;
      coordinatorOf?: string | undefined;
    }[];
  },
): boolean =>
  outcome === "questions" ||
  outcome === "stopped" ||
  (kind !== "worker_report" &&
    (conversationId === coordinator ||
      conversations.some(
        ({ id, coordinatorOf }) =>
          id === conversationId && coordinatorOf !== undefined,
      )));

/**
 * `POST /api/inbox/read`: marks these items read, and these conversations' failures seen; everything when both are
 * absent. A failure once seen no longer counts as needing the owner, until a later run fails.
 */
export const MarkInboxRead = z.object({
  ids: z.array(z.number().int()).optional(),
  failures: z.array(ConversationId).optional(),
});

export type MarkInboxRead = z.infer<typeof MarkInboxRead>;

/** One thing that happened on this machine. `GET /api/activity?count=N`, newest first. */
export const ActivityEvent = z.object({
  id: z.number().int(),
  /** When it ended. */
  at: z.number(),
  /**
   * An answer that ended, a studio's job that did, a subscription handing its work to another, Core starting, or a
   * program that Linux ended because agents and studios had used all their memory.
   */
  kind: z.enum(["answer", "job", "switch", "started", "memory"]),
  conversationId: ConversationId.optional(),
  /** The conversation's title then, so a deleted one still says what it was. */
  title: z.string(),
  outcome: z.enum(["answered", "failed", "stopped"]).optional(),
  /** Its last words, or why it failed, on one line. */
  text: z.string().optional(),
  ms: z.number().nonnegative().optional(),
  /** What the run spent; absent for answers from before Core kept this. */
  tokens: z.number().nonnegative().optional(),
  cost: z.number().nonnegative().optional(),
  /** "provider/model". */
  model: z.string().optional(),
});

export type ActivityEvent = z.infer<typeof ActivityEvent>;

/** One line of the record: something that ran, or what the owner agreed to or took back. */
export const RecordEntry = z.object({
  id: z.number().int(),
  at: z.number(),
  kind: z.enum(["ran", "yes", "no"]),
  /** The conversation's title then, a hook, a widget or a studio, or "You". */
  who: z.string(),
  /** Whose message it answered. */
  asked: z.string().optional(),
  conversationId: ConversationId.optional(),
  tool: z.string().optional(),
  /** The command or the arguments; for a yes, what was agreed to. */
  text: z.string(),
  outcome: z.enum(["done", "failed", "stopped", "refused"]).optional(),
  /** Why it failed, was refused or was cut off: the end of what it said. */
  why: z.string().optional(),
  /** What held it back, such as the fence or the person's no. */
  heldBy: z.string().optional(),
  /** The helper inside Claude Code that did it. */
  helper: z.string().optional(),
  /** How often it ran the same way that day. */
  times: z.number().int().optional(),
  /** The yes that let it run; empty when that is older than the record. */
  yes: z
    .object({ id: z.number().int(), at: z.number(), text: z.string() })
    .partial()
    .optional(),
});

export type RecordEntry = z.infer<typeof RecordEntry>;

/** `GET /api/record?q=&before=&count=`, newest first. */
export type RecordPage = { entries: RecordEntry[]; more: boolean };

export const CoreReport = z.object({
  id: z.number().int(),
  at: z.number(),
  kind: z.string(),
  message: z.string(),
  conversationId: ConversationId.optional(),
  /** The task's kind, such as `pi.tool`. */
  task: z.string().optional(),
  extension: z.string().optional(),
  reason: z.string().optional(),
});

export type CoreReport = z.infer<typeof CoreReport>;

/** One thing a run did: asked a model, called a tool, or something Durable did, such as a summary. */
export const TraceStep = z.object({
  kind: z.enum(["model", "tool", "note"]),
  /** The model, the tool, or what happened. */
  name: z.string(),
  at: z.number(),
  ms: z.number().nonnegative().optional(),
  /** A tool's arguments or the model's words, on one line. */
  text: z.string().optional(),
  error: z.string().optional(),
  /** What a model request sent, how much of that came from the provider's cache, and what came back. */
  input: z.number().nonnegative().optional(),
  cached: z.number().nonnegative().optional(),
  output: z.number().nonnegative().optional(),
  cost: z.number().nonnegative().optional(),
  /** How many characters a tool gave back. */
  size: z.number().int().nonnegative().optional(),
  /** The conversation of the agent the call started. */
  conversationId: ConversationId.optional(),
});

export type TraceStep = z.infer<typeof TraceStep>;

/** `GET /api/conversations/:id/trace?at=`: one run, from the message that started it to its end. */
export const RunTrace = z.object({
  /** The entry of the message that started it. */
  id: z.number().int(),
  conversationId: ConversationId,
  /** The message, on one line. */
  text: z.string(),
  at: z.number(),
  ms: z.number().nonnegative(),
  steps: z.array(TraceStep),
  /** The run before this one. */
  previous: z.number().int().optional(),
});

export type RunTrace = z.infer<typeof RunTrace>;
