// The work ledger: one row for each piece of work handed out.

import { z } from "zod";
import { ConversationId } from "../base.ts";

/**
 * `GET /api/usage/breakdown`: the store's spend, split by project (conversations in none, and deleted ones, apart) and
 * the conversations that spent most.
 */
/** What sort of work a ledger row is. */
export const WorkKind = z.enum(["build", "bug", "research", "other"]);

export type WorkKind = z.infer<typeof WorkKind>;

/** How a ledger row's work went. */
export const WorkOutcome = z.enum(["good", "ok", "redo", "failed"]);

export type WorkOutcome = z.infer<typeof WorkOutcome>;

/** Where a piece of work in the ledger stands. `waiting_on_owner` is worked out from the questions waiting for the owner. */
export const WorkState = z.enum([
  "queued",
  "running",
  "waiting_on_owner",
  "blocked",
  "done",
  "failed",
]);

export type WorkState = z.infer<typeof WorkState>;

/**
 * One piece of work in the ledger: what Athena handed to a project, a worker a coordinator started, or something
 * Athena or the owner tracks by hand. Delegation makes rows; reports, questions and workers ending move them along.
 */
export const WorkItem = z.object({
  id: z.string(),
  title: z.string(),
  projectId: z.string().optional(),
  /** Who has it: Athena, a project's coordinator, a worker, or the owner. */
  owner: z.enum(["athena", "lead", "worker", "owner"]),
  /** The conversation doing it, to open. */
  conversationId: ConversationId.optional(),
  /** The conversation that asked for it. */
  requestedBy: ConversationId.optional(),
  state: WorkState,
  /** The result, or why it is blocked or failed, in a line or two. */
  result: z.string().optional(),
  /** The Athena handoffs it carries: the first delegation and its follow-ups. */
  handoffs: z.array(z.string()).optional(),
  /** What sort of work it is, guessed from its title when it was made; Athena or the owner can correct it. */
  kind: WorkKind.optional(),
  /** The model that did it (`provider/model`) and its thinking level, as the doing conversation had them. */
  model: z.string().optional(),
  thinking: z.string().optional(),
  /** Tokens the doing conversation spent, when it ended. */
  tokens: z.number().int().nonnegative().optional(),
  /** How it went: good, ok, redo (the same task came back within a day) or failed. */
  outcome: WorkOutcome.optional(),
  /** Durable merge-recovery settlement, retained if the row is reopened. */
  mergeRecovery: z.enum(["interrupted", "outcome"]).optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type WorkItem = z.infer<typeof WorkItem>;

/** `PATCH /api/work/:id`: the owner moves a row along or notes its result. */
export const UpdateWork = z.object({
  state: WorkState.optional(),
  kind: WorkKind.optional(),
  outcome: WorkOutcome.optional(),
  result: z.string().max(2000).optional(),
  title: z.string().trim().min(1).max(200).optional(),
});

export type UpdateWork = z.infer<typeof UpdateWork>;

/** `POST /api/stop-everything`: how many conversations had work, and how many are still ending theirs. */
export type StoppedAll = { conversations: number; left: number };
