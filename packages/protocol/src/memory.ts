// The coordinators' notes, and the changes to them that agents suggest.

import { z } from "zod";
import { ConversationId } from "./base.ts";

/**
 * A note a coordinator keeps between conversations: Athena's own (`scope` "global") or a project coordinator's (the
 * project's id). It is put in that coordinator's instructions; the owner sees, edits and deletes them.
 */
export const MemoryNote = z.object({
  id: z.string(),
  scope: z.string(),
  text: z.string(),
  at: z.number(),
});

export type MemoryNote = z.infer<typeof MemoryNote>;

/** `POST /api/notes`, and `PATCH /api/notes/:id` with `text` alone. */
export const SaveNote = z.object({
  scope: z.string().min(1).max(100),
  text: z.string().trim().min(1, "Write the note.").max(2000),
});

export type SaveNote = z.infer<typeof SaveNote>;

/** A note an agent proposes to keep or drop. Nothing changes until the owner approves, unless it is `auto`. */
export const Proposal = z.object({
  id: z.string(),
  /** The notes file it changes. */
  target: z.string(),
  /** Whose notes ("global" for Athena's, else a project's id), and whether to add or drop it. */
  note: z.object({
    scope: z.string(),
    action: z.enum(["add", "remove"]),
    text: z.string(),
  }),
  /** Why, in a sentence or two. */
  reason: z.string(),
  state: z.enum([
    "pending",
    "approved",
    "applied",
    "rejected",
    "failed",
    "reverted",
  ]),
  /**
   * Applied by Core without asking: a note learned after a turn. It waits in the Inbox until the owner keeps it (approve) or reverts it (reject); `decidedAt` is set then.
   */
  auto: z.literal(true).optional(),
  /** Why applying it failed. */
  error: z.string().optional(),
  /** Where it came from: the conversation reviewed or the one that asked. */
  conversationId: ConversationId.optional(),
  createdAt: z.number(),
  decidedAt: z.number().optional(),
});

export type Proposal = z.infer<typeof Proposal>;

/** `POST /api/proposals/:id`: the owner's decision on a proposal. */
export const DecideProposal = z.object({
  decision: z.enum(["approve", "reject"]),
});

export type DecideProposal = z.infer<typeof DecideProposal>;
