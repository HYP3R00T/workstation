// The Activity page: what was done in a period, filtered, summed and grouped on Core, and what it says of the work that
// runs now. Its rows are finished answers in numbers; their words come from elsewhere and may be gone.

import { z } from "zod";
import type { ActivityEvent, RecordEntry } from "./activity.ts";

/** Who asked for an answer. `agent` is one that is neither Athena nor a project's Lead. */
export const WorkAsker = z.enum([
  "you",
  "athena",
  "lead",
  "agent",
  "schedule",
  "studio",
  "workstation",
]);
export type WorkAsker = z.infer<typeof WorkAsker>;

export const WorkPeriod = z.enum(["today", "week", "month", "all"]);
export type WorkPeriod = z.infer<typeof WorkPeriod>;

export const WorkGrouping = z.enum([
  "project",
  "conversation",
  "model",
  "by",
  "day",
]);
export type WorkGrouping = z.infer<typeof WorkGrouping>;

/** The query of every address here. All of it holds for everything that comes back. */
export const WorkFilter = z.object({
  period: WorkPeriod.default("week"),
  /** One part of the period, such as a day: everything but the line keeps to it. */
  from: z.coerce.number().optional(),
  to: z.coerce.number().optional(),
  /** A project's id, or `none`. */
  project: z.string().optional(),
  /** "provider/model". */
  model: z.string().optional(),
  by: WorkAsker.optional(),
  failed: z.literal("1").optional(),
  q: z.string().optional(),
  group: WorkGrouping.default("project"),
  /** One group's answers only. */
  key: z.string().optional(),
  count: z.coerce.number().int().min(1).max(1000).default(50),
});
export type WorkFilter = z.infer<typeof WorkFilter>;

/** One choice of a filter. A model's and an asker's name is the page's to find. */
export type WorkChoice = { key: string; name?: string; tokens: number };

export type WorkGroup = WorkChoice & {
  answers: number;
  failed: number;
  /** Spent before answers were written down: only the day and the model are known. */
  earlier?: true;
};

/** `GET /api/work`. */
export type WorkPage = {
  tokens: number;
  answers: number;
  failed: number;
  /** When the period reaches back further than what is known: from when tokens, and from when answers are. */
  since?: { tokens: number; answers: number };
  /** The same length of time before, or for today an average day; only where all of that is known. */
  before?: number;
  /** Tokens over the period, oldest first. */
  line: { at: number; to: number; tokens: number }[];
  step: "hour" | "day" | "week";
  choices: Record<"project" | "model" | "by", WorkChoice[]>;
  groups: WorkGroup[];
  more: boolean;
  /** Something ran in this period outside every finished answer: `GET /api/work/apart`. */
  apart: boolean;
};

export type WorkAnswer = {
  id: number;
  /** When it ended. */
  at: number;
  ms?: number;
  conversationId: number;
  /** The conversation is still there to open. */
  open: boolean;
  /** An agent without a conversation of its own in the lists did it: title and `conversationId` are of the one it worked for. */
  helper?: true;
  title?: string;
  project?: string;
  projectName?: string;
  models: string[];
  by?: WorkAsker;
  outcome: "answered" | "stopped" | "failed";
  /** Its last words, or why it failed. */
  text?: string;
  tokens: number;
  steps: number;
  failedSteps: number;
};

/** `GET /api/work/answers`: newest first. */
export type WorkAnswers = { answers: WorkAnswer[]; more: boolean };

/** `GET /api/work/answers/:id`: what it ran and what was agreed to meanwhile, oldest first. */
export type WorkSteps = { entries: RecordEntry[]; more: boolean };

/** What ran outside every finished answer, newest first: hooks, widgets, studios, what the owner allowed or changed. */
export type WorkApart = {
  lines: (
    | { at: number; entry: RecordEntry }
    | { at: number; event: ActivityEvent }
  )[];
  more: boolean;
};

/** `GET /api/work/live`: what Core knows of each conversation at work, by id. Leaves out what it did not see begin. */
export type LiveWork = Record<
  string,
  {
    by?: WorkAsker;
    tokens?: number;
    since?: number;
    /** The one model it has used since it began. */
    model?: string;
  }
>;
