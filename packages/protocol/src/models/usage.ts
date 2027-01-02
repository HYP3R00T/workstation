// What models cost: tokens, money and the limits of subscriptions.

import { z } from "zod";
import { WorkKind } from "../agents/work.ts";

/** Tokens and cost, as the providers report them. Cost is in US dollars, from the model catalogue's prices. */
export const Usage = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
  totalTokens: z.number(),
  cost: z.number(),
});

export type Usage = z.infer<typeof Usage>;

/** Spend in total and per `provider/model` (models) or tool name (tools). `GET /api/usage` gives the whole store's. */
export const UsageSummary = z.object({
  total: Usage,
  models: z.record(z.string(), Usage),
  tools: z.record(z.string(), Usage),
});

export type UsageSummary = z.infer<typeof UsageSummary>;

/** One line of the outcome rollup: a kind of work done on one model, and how it went. */
export const OutcomeRow = z.object({
  kind: WorkKind,
  model: z.string(),
  count: z.number().int().nonnegative(),
  good: z.number().int().nonnegative(),
  ok: z.number().int().nonnegative(),
  redo: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  tokens: z.number().int().nonnegative(),
});

export type OutcomeRow = z.infer<typeof OutcomeRow>;

export const UsageBreakdown = z.object({
  summary: UsageSummary,
  /** The work ledger's last seven days, by kind of work and model. */
  outcomes: z.array(OutcomeRow).optional(),
  projects: z.array(
    z.object({
      /** Absent for conversations in no project, and for deleted conversations (`deleted`). */
      projectId: z.string().optional(),
      name: z.string(),
      deleted: z.boolean().optional(),
      conversations: z.number().int().nonnegative(),
      usage: Usage,
    }),
  ),
  conversations: z.array(
    z.object({
      id: z.number().int().positive(),
      title: z.string(),
      projectId: z.string().optional(),
      usage: Usage,
      /** Its spend per `provider/model`. */
      models: z.record(z.string(), Usage),
    }),
  ),
});

export type UsageBreakdown = z.infer<typeof UsageBreakdown>;

/** One day's spend; no numbers for a day before Core first counted. `GET /api/usage/days?count=N`. */
export const UsageDay = z.object({
  /** The local date, YYYY-MM-DD. */
  date: z.string(),
  tokens: z.number().optional(),
  cost: z.number().optional(),
  /** What each `provider/model` spent that day; days counted before Core split them have none. */
  models: z.record(z.string(), Usage).optional(),
  /**
   * From this day on the tokens of helpers inside Claude Code count too, so it and those after it are not to be compared
   * with the days before.
   */
  helpersFrom: z.literal(true).optional(),
});

export type UsageDay = z.infer<typeof UsageDay>;

/** What Core knows of one subscription (models/usage/subscriptions.ts). `GET /api/usage/subscriptions`. */
export const SubscriptionUsage = z.object({
  provider: z.string(),
  name: z.string(),
  windows: z.array(
    z.object({
      /** The window's length; 5 and 168 (a week) are always listed. */
      hours: z.number(),
      /** Tokens Workstation itself spent in it; other apps on the same plan are not in this count. */
      tokens: z.number().optional(),
      /** The share of the plan used, by every app, when the provider said so. */
      usedPercent: z.number().optional(),
      resetsAt: z.number().optional(),
    }),
  ),
  /** When the provider last said what is used. */
  checkedAt: z.number().optional(),
  /** The limit was reached. `known` is false when the provider gave no reset time and `until` is Core's next try. */
  out: z.object({ until: z.number(), known: z.boolean() }).optional(),
  /** Where its work goes meanwhile, as "provider/model". */
  standIn: z.string().optional(),
});

export type SubscriptionUsage = z.infer<typeof SubscriptionUsage>;

/** The plan of each Claude account somebody is signed in to. `GET /api/claude-code/usage`. */
export const ClaudeAccountsUsage = z.object({
  accounts: z.array(
    z.object({ id: z.string(), inUse: z.boolean(), usage: SubscriptionUsage }),
  ),
});

export type ClaudeAccountsUsage = z.infer<typeof ClaudeAccountsUsage>;

/** The Claude account in use came to the share the owner set, or to its limit. */
export const PlanNews = z.object({
  id: z.string(),
  /** What it is called. */
  account: z.string(),
  /** Its limit is reached. */
  out: z.boolean(),
  /** The window that is used most. */
  hours: z.number().optional(),
  usedPercent: z.number().optional(),
  resetsAt: z.number().optional(),
  /** The account that answers from now on, where it was switched. */
  next: z.string().optional(),
  /** The owner chose the full account for some conversations alone: those stay on it. */
  chosen: z.boolean().optional(),
  /** How many others somebody is signed in to. */
  others: z.number().int().nonnegative(),
});

export type PlanNews = z.infer<typeof PlanNews>;

/** What paid keys cost today and this month, in dollars, and the limits set on it. `GET /api/usage/spending`. */
export const SpendingState = z.object({
  today: z.number(),
  month: z.number(),
  dayLimit: z.number().optional(),
  monthLimit: z.number().optional(),
});

export type SpendingState = z.infer<typeof SpendingState>;

/** Work that waits at a spending limit. `POST /api/spending/go-on` with its `id` lets it go on. */
export const SpendingWait = z.object({
  id: z.string(),
  /** The limit, in words. */
  text: z.string(),
  at: z.number(),
  /** When it goes on by itself, where that is known. */
  until: z.number().optional(),
  /** The conversations whose next step waits. */
  conversations: z.array(z.number().int().positive()),
  /** Others that were turned away meanwhile, such as a studio, by name. */
  others: z.array(z.string()),
});

export type SpendingWait = z.infer<typeof SpendingWait>;

export const GoOnSpending = z.object({ id: z.string().min(1).max(300) });

export type GoOnSpending = z.infer<typeof GoOnSpending>;
