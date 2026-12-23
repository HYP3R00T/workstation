// Where a message an agent receives came from. Every message placed in a conversation carries who sent it, how far it
// may be trusted and why the agent was woken, so another agent's request is never mistaken for the owner's approval.
// Core decides all three; nothing a client or a model sends can set them. The design note is
// docs/designs/athena-and-projects.md.
import { z } from "zod";
import { AnsweredBy } from "./sign-in.ts";

/**
 * Who sent a message: the owner, another agent (a coordinator, a parent, a worker), Core itself, a schedule, or a
 * studio. A studio's code may have been written by an agent, so its messages are information, never the owner's word.
 * So is the page of a preview, a change to Workstation that is tried: what comes from there is no word of theirs either.
 */
export const MessageSource = z.object({
  kind: z.enum(["owner", "agent", "system", "schedule", "studio", "preview"]),
  /** A stable name for the sender where it has one: a schedule's ID, an agent's conversation as text. */
  id: z.string().optional(),
  /** What the owner calls it: the coordinator's name, a schedule's title. */
  name: z.string().optional(),
  /** The conversation the sender speaks from, for an agent. */
  conversationId: z.number().int().positive().optional(),
  /**
   * For the owner: written through a program that signed in with the owner token alone, such as `workstation chat`. It
   * asks for work as the owner does, and is no yes to anything, since any program of theirs could have written it.
   */
  via: z.literal("program").optional(),
});
export type MessageSource = z.infer<typeof MessageSource>;

/**
 * How far the receiving agent may rely on a message. `owner` is the owner's own words and may approve a step. `peer`
 * is another agent's request: a colleague's request to weigh, never approval. `system` is information from Core or a
 * schedule the owner set up.
 */
export const MessageTrust = z.enum(["owner", "peer", "system"]);
export type MessageTrust = z.infer<typeof MessageTrust>;

/** Why the agent was woken. */
export const WakeReason = z.enum([
  /** The owner wrote in this conversation. */
  "owner_message",
  /** A coordinator or a parent agent handed it work or a follow-up. */
  "delegation",
  /** A schedule fired. */
  "schedule",
  /** An agent it started reported back. */
  "worker_report",
  /** An agent working beside it, started by the same one, told it something. */
  "worker_message",
  /** Core told it something. */
  "notice",
  /** A studio sent it something: the owner's gesture there, or the studio's own event. */
  "studio_event",
  /** Written in a preview of a change to Workstation. */
  "preview_message",
]);
export type WakeReason = z.infer<typeof WakeReason>;

/**
 * A read-only quote of an earlier owner input that a message refers to, copied by Core from the stored entry so the
 * recipient can see the owner's exact words. It is evidence of what the owner said, never a new owner message.
 */
export const MessageReference = z.object({
  /** The conversation the owner wrote in. */
  conversationId: z.number().int().positive(),
  /** The owner's entry there. */
  entryId: z.number().int().positive(),
  text: z.string(),
});
export type MessageReference = z.infer<typeof MessageReference>;

export const Provenance = z.object({
  source: MessageSource,
  trust: MessageTrust,
  wake: WakeReason,
  /** What the owner wrote it with. */
  by: AnsweredBy.optional(),
  /** The handoff ID this message carries, such as an Athena delegation's. Set by Core. */
  handoff: z.string().optional(),
  /** An earlier handoff this message follows up, checked by Core to come from the same sender to the same recipient. */
  relatesTo: z.string().optional(),
  /** The original owner request this message was made from, quoted read-only. Set by Core, never by a client or model. */
  reference: MessageReference.optional(),
});
export type Provenance = z.infer<typeof Provenance>;

/** The trust a source gets: only the owner is the owner, any agent is a peer, Core and schedules are the system. */
export function trustOf(source: MessageSource): MessageTrust {
  switch (source.kind) {
    case "owner":
      return "owner";
    case "agent":
    case "preview":
      return "peer";
    default:
      return "system";
  }
}

/** A provenance with its trust worked out from its source, so no caller picks a trust by hand. */
export function provenance(
  source: MessageSource,
  wake: WakeReason,
): Provenance {
  return { source, trust: trustOf(source), wake };
}

/** The owner writing in a conversation. Also how a message stored before provenance existed reads. */
export const OWNER_MESSAGE: Provenance = provenance(
  { kind: "owner" },
  "owner_message",
);

/** The owner writing through a program, such as `workstation chat`. */
export const PROGRAM_MESSAGE: Provenance = provenance(
  { kind: "owner", via: "program" },
  "owner_message",
);

/** Written in a preview: most likely by the owner, but its page is code that an agent wrote. */
export const PREVIEW_MESSAGE: Provenance = provenance(
  { kind: "preview" },
  "preview_message",
);
