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
  /**
   * Where it came from: the conversation it was kept in, the owner's own words here, their edit of the notes file, or a
   * review of past conversations. Absent for one from before this was kept.
   */
  from: z.union([z.number(), z.enum(["you", "file", "review"])]).optional(),
});

export type MemoryNote = z.infer<typeof MemoryNote>;

/** `POST /api/notes`, and `PATCH /api/notes/:id` with `text` alone. */
export const SaveNote = z.object({
  scope: z.string().min(1).max(100),
  text: z.string().trim().min(1, "Write the note.").max(2000),
});

export type SaveNote = z.infer<typeof SaveNote>;

/** What Core counted in past work: the reason for a change, and what tells later whether it helped. */
export const Evidence = z.object({
  kind: z.enum(["correction", "failure", "request"]),
  /** The owner's words, or the call that failed. */
  text: z.string(),
  times: z.number(),
  /** For a failure: the tool. */
  tool: z.string().optional(),
});

export type Evidence = z.infer<typeof Evidence>;

/**
 * A change an agent proposes: a note to keep or drop, or an edit of a text agents work by. Nothing changes until the
 * owner approves, unless it is `auto`.
 */
export const Proposal = z.object({
  id: z.string(),
  /** The file it changes. */
  target: z.string(),
  /** Whose notes ("global" for Athena's, else a project's id), and whether to add or drop it. */
  note: z
    .object({
      scope: z.string(),
      action: z.enum(["add", "remove"]),
      text: z.string(),
    })
    .optional(),
  /** A passage of a skill, a persona or the instructions, and what replaces it; with none before, a new file. */
  edit: z
    .object({
      kind: z.enum(["skill", "persona", "instructions"]),
      name: z.string(),
      before: z.string().optional(),
      after: z.string(),
    })
    .optional(),
  /**
   * Repeated work that could become a skill, a tool, a hook or a workflow: the message that starts making it, as the
   * owner's own, on their yes.
   */
  offer: z.string().optional(),
  /** Turned down for good: it is not offered again. */
  never: z.literal(true).optional(),
  because: Evidence.optional(),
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
   * Applied by Core without asking: a note learned after a turn. It waits in the Inbox until the owner keeps it (approve) or reverts it (undo); `decidedAt` is set then.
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

/** `POST /api/proposals/:id`: the owner's decision on a proposal. What was applied can be undone at any time. */
export const DecideProposal = z.object({
  decision: z.enum(["approve", "reject", "never", "undo"]),
});

export type DecideProposal = z.infer<typeof DecideProposal>;

/** What was learned and applied, newest first. */
export const LearnedChange = z.object({
  proposal: Proposal,
  /** How often what it was made for came up in the days since, and in as many days before. */
  effect: z
    .object({ before: z.number(), since: z.number(), days: z.number() })
    .optional(),
});

export type LearnedChange = z.infer<typeof LearnedChange>;

/** `GET /api/learning`. */
export const Learning = z.object({
  /** The model it uses, or why there is none. */
  using: z.string().optional(),
  missing: z.string().optional(),
  /** When past work was last reviewed. */
  reviewedAt: z.number().optional(),
  learned: z.array(LearnedChange),
});

export type Learning = z.infer<typeof Learning>;

/** `GET /api/memory/topics`: what Athena wrote down at length, a file each, which she reads when a task needs it. */
export type MemoryTopic = { name: string; text: string; changedAt: number };

/** `PUT /api/memory/topics/:name`. */
export const SaveTopic = z.object({ text: z.string().min(1).max(100_000) });
