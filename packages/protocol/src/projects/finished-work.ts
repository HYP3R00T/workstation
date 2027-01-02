// The Activity page: what was done in a period, filtered, summed and grouped on Core, and what it says of the work that
// runs now. Its rows are finished answers in numbers; their words come from elsewhere and may be gone.

import { z } from "zod";
import { baseProvider } from "../models/models.ts";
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
  "account",
  "by",
  "day",
]);
export type WorkGrouping = z.infer<typeof WorkGrouping>;

/**
 * An account that answers ran on. A provider's id for what pi runs, where each account has one; for Claude Code, its
 * account's own after a "#". Never an address or a name.
 */
export const claudeAccountKey = (id: string): string => `claude-code#${id}`;

/** What stands for an account of this provider's that nobody wrote down, as in every answer from before they were. */
export const accountNotRecorded = (provider: string): string => `${provider}?`;

/** The provider and, where it is known, which of its accounts. Claude Code's first one has no id. */
export function accountParts(key: string): {
  provider: string;
  account?: string;
} {
  if (key.endsWith("?")) return { provider: key.slice(0, -1) };
  const [provider = "", account = key] = key.split("#", 2);
  return { provider: baseProvider(provider), account };
}

/** The query of every address here. All of it holds for everything that comes back. */
export const WorkFilter = z.object({
  period: WorkPeriod.default("week"),
  /** One part of the period, such as a day: everything but the line keeps to it. */
  from: z.coerce.number().optional(),
  to: z.coerce.number().optional(),
  /** A project's id, or `none`. */
  project: z.string().optional(),
  /** "provider/model", with the provider's own id whichever of its accounts it was. */
  model: z.string().optional(),
  /** As `claudeAccountKey` and the others here write it. */
  account: z.string().optional(),
  /** One schedule's answers, by its id. For the list of answers alone. */
  schedule: z.string().optional(),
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

/** A project, by its id or `none`. */
export type WorkName = { key: string; name?: string };

export type WorkGroup = WorkChoice & {
  answers: number;
  failed: number;
  /** Spent before answers were written down: only the day and the model are known. */
  earlier?: true;
  /** The project of a conversation, and those that most of a day went to, at most three. */
  projects?: WorkName[];
};

/** `GET /api/work`. */
export type WorkPage = {
  /** What it answers: a page may still show one while it waits for another. */
  filter: WorkFilter;
  tokens: number;
  answers: number;
  failed: number;
  /** When the period reaches back further than what is known: from when tokens, and from when answers are. */
  since?: { tokens: number; answers: number };
  /** The same length of time before, or for today an average day; only where all of that is known. */
  before?: number;
  /** Tokens over the period, oldest first, and what of them each of `layers` has. */
  line: { at: number; to: number; tokens: number; parts: WorkChoice[] }[];
  /** What the line is made of: the groups, or the projects for conversations and days. It keeps to the whole period. */
  layers: WorkChoice[];
  step: "hour" | "day" | "week";
  choices: Record<"project" | "model" | "account" | "by", WorkChoice[]>;
  groups: WorkGroup[];
  /** Groups that were too many to be sent. */
  left: number;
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
  /** What it spent on each model with each account. */
  ran: { model: string; account: string; tokens: number }[];
  by?: WorkAsker;
  outcome: "answered" | "stopped" | "failed";
  /** Its last words, or why it failed. */
  text?: string;
  tokens: number;
  steps: number;
  failedSteps: number;
};

/** `GET /api/work/answers`: newest first. */
export type WorkAnswers = { answers: WorkAnswer[]; left: number };

/** A conversation inside an opened group: what of it is in there. */
export type WorkTalk = {
  conversationId: number;
  open: boolean;
  title?: string;
  project?: string;
  projectName?: string;
  /** The schedule that started it, where that was written down. */
  schedule?: string;
  answers: number;
  failed: number;
  tokens: number;
  models: string[];
  /** When its newest answer ended, how, and its last words. */
  at: number;
  outcome: WorkAnswer["outcome"];
  text?: string;
};

/** `GET /api/work/inside`: what an opened group is made of. Its numbers are of its answers alone. */
export type WorkInside = {
  answers: number;
  failed: number;
  tokens: number;
  /** How long those worked whose time is known, and how many they are. */
  ms: number;
  timed: number;
  conversations: number;
  days: number;
  projects: number;
  first: number;
  last: number;
  /** The model that most was spent on. */
  model?: string;
  sections: WorkSection[];
};

/** `left` are those too many to be sent. */
export type WorkSection = { left: number } & (
  | { kind: "talks"; project?: WorkName; rows: WorkTalk[] }
  | { kind: "schedules"; rows: WorkTalk[] }
  | { kind: "project" | "model" | "account"; rows: WorkChoice[] }
);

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
    account?: string;
  }
>;
