// Questions an agent asks the owner, and their answers.

import { z } from "zod";
import { ConversationId } from "./base.ts";

/** One choice in a question, with the agent's argument for it. */
export const AskOption = z.object({
  id: z.string(),
  label: z.string(),
  reason: z.string().optional(),
  /**
   * What choosing it does to the action the question is about: `approve` allows it, `hold` keeps it from running until
   * a later, explicit approval, `decline` refuses it. Absent: an ordinary choice. A hold or a decline is a real answer,
   * not the same as setting the question aside.
   */
  effect: z.enum(["approve", "hold", "decline"]).optional(),
});

export type AskOption = z.infer<typeof AskOption>;

/** One field of a `form` question. */
export const AskField = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum([
    "text",
    "long",
    "number",
    "date",
    "single",
    "multi",
    "confirm",
  ]),
  options: z.array(z.object({ id: z.string(), label: z.string() })).optional(),
  /** May be left empty. */
  optional: z.boolean().optional(),
  /** What it starts with. */
  value: z
    .union([z.string(), z.number(), z.boolean(), z.array(z.string())])
    .optional(),
});

export type AskField = z.infer<typeof AskField>;

/** A form's answer: what each field holds, by its id. A field left empty is absent. */
export const FormAnswer = z.record(
  z.string(),
  z.union([
    z.string().max(20_000),
    z.number(),
    z.boolean(),
    z.array(z.string().max(2000)).max(100),
  ]),
);

export type FormAnswer = z.infer<typeof FormAnswer>;

/** A question the agent asks the owner with the `ask_human` tool. */
export const AskQuestion = z.object({
  title: z.string(),
  message: z.string().optional(),
  /**
   * `text` a written answer, `single` one option, `multi` any number, `confirm` yes or no, `form` several fields.
   * `secret` a password or key: only Core's own tool asks it, and what is typed goes to the secret store alone.
   */
  kind: z.enum(["text", "single", "multi", "confirm", "form", "secret"]),
  /** Where a `secret` is kept: under this name, for the machine, one project, or one studio's setting. */
  secret: z
    .object({
      name: z.string(),
      projectId: z.string().optional(),
      studioId: z.string().optional(),
      /** The place in words: "this project", "this computer". */
      place: z.string(),
      /** There is one under that name, which this replaces. */
      replaces: z.boolean().optional(),
    })
    .optional(),
  fields: z.array(AskField).optional(),
  options: z.array(AskOption).optional(),
  /** A yes that switches something on or gives something away: only the person's own click on the card answers it. */
  cardOnly: z.boolean().optional(),
  /** The owner may write an answer of their own instead of picking. */
  allowOther: z.boolean().optional(),
  /** The artifact revision an approval is bound to, echoed in the answer so it never covers a later revision. */
  revision: z.string().optional(),
  /** Where the owner can look before answering: a conversation, a file, or both. Set by Core where it can. */
  link: z
    .object({
      conversationId: z.number().int().positive().optional(),
      label: z.string().optional(),
      path: z.string().optional(),
    })
    .optional(),
});

export type AskQuestion = z.infer<typeof AskQuestion>;

/** One waiting question: the conversation whose call asks it, and that call. */
export const QuestionRef = z.object({
  conversationId: z.number().int().positive(),
  callId: z.string(),
});

export type QuestionRef = z.infer<typeof QuestionRef>;

/** A question's stable key, `<conversationId>:<callId>`: the same in every view that shows it. */
export function questionKey(ref: QuestionRef): string {
  return `${ref.conversationId}:${ref.callId}`;
}

/** `POST /api/conversations/:id/asks/:callId/save`: set the question aside for later (true), or reopen it (false). */
export const SaveQuestion = z.object({ saved: z.boolean() });

export type SaveQuestion = z.infer<typeof SaveQuestion>;

/**
 * The owner's reply: an answer (text, an option id, option ids, yes or no, or a form's fields), a decline, or `discuss`: what they
 * wrote in the message box instead of answering, carried in `note`.
 * Sent to `POST /api/conversations/:id/answer` with the call's ID.
 */
export const AskAnswer = z.object({
  outcome: z.enum(["answered", "declined", "discuss"]),
  value: z
    .union([
      z.string().max(20_000),
      z.array(z.string().max(2000)).max(100),
      z.boolean(),
      FormAnswer,
    ])
    .optional(),
  note: z.string().max(20_000).optional(),
});

export type AskAnswer = z.infer<typeof AskAnswer>;

export const AnswerAsk = z.object({ callId: z.string(), answer: AskAnswer });

export type AnswerAsk = z.infer<typeof AnswerAsk>;

/** What gave the owner's answer: which client, and the sign-in it used, by its public ID and when it was made. */
export const AnsweredBy = z.object({
  /** `message`: Athena passed on what the owner wrote to her. */
  client: z.enum(["desktop", "browser", "phone", "terminal", "message"]),
  session: z.string().optional(),
  signedInAt: z.number().optional(),
});

export type AnsweredBy = z.infer<typeof AnsweredBy>;

export const ANSWERED_BY: Record<AnsweredBy["client"], string> = {
  desktop: "desktop app",
  browser: "browser",
  phone: "phone",
  terminal: "terminal",
  message: "message to Athena",
};

/**
 * One question for the owner as every view shares it, keyed by `questionKey`. `pending` needs an answer, `saved` was set
 * aside with Answer later and still waits unanswered, `resolved` was answered, declined, or stopped waiting. Core keeps
 * every pending and saved question, and the newest resolved ones so a stale card can say what happened.
 */
export const QuestionInfo = z.object({
  key: z.string(),
  /** The conversation whose call asks it; answers go there with `callId`. */
  conversationId: ConversationId,
  callId: z.string(),
  title: z.string(),
  /** The whole question, so any view can show the same card. */
  question: AskQuestion,
  projectId: z.string().optional(),
  projectName: z.string().optional(),
  /** Where the question comes from: the coordinator itself, a worker's open question, or a conversation of its own. */
  origin: z.object({
    conversationId: ConversationId,
    title: z.string(),
    kind: z.enum(["coordinator", "worker", "conversation"]),
  }),
  /** The worker whose wait this answers, when Core linked it; Core delivers the decision there once. */
  worker: z
    .object({
      conversationId: ConversationId,
      /** The background agent's anchor task, its ID in `agent list`. */
      anchor: z.number().int().positive(),
    })
    .optional(),
  /** The Athena handoff the work belongs to. */
  handoff: z.string().optional(),
  /**
   * The asking call did not wait on it: the coordinator goes on working, and Core hands the answer to `worker`. Its
   * card shows from this record in the asker's conversation too, since no live call carries it.
   */
  detached: z.boolean().optional(),
  state: z.enum(["pending", "saved", "resolved"]),
  /** How it was resolved, while `resolved`. */
  resolution: z
    .object({
      outcome: z.enum([
        "answered",
        "declined",
        "discuss",
        "expired",
        "superseded",
      ]),
      /** The chosen option's label or a short answer. */
      label: z.string().optional(),
      at: z.number(),
      by: AnsweredBy.optional(),
    })
    .optional(),
  askedAt: z.number(),
  savedAt: z.number().optional(),
});

export type QuestionInfo = z.infer<typeof QuestionInfo>;
