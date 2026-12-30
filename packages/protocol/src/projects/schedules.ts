// Schedules: work that starts by itself.
import { z } from "zod";

/** What on GitHub starts a schedule. */
export const GitHubEvent = z.enum(["issue", "pull", "comment", "check"]);

export type GitHubEvent = z.infer<typeof GitHubEvent>;

/**
 * When a schedule fires: once at a time, every so many minutes or hours, on a cron expression (five fields: minute,
 * hour, day of month, month, day of week) in a time zone, or on an event: a new file in a folder, or a new issue, pull
 * request, comment by someone else or failed check in a project's GitHub repository, or new mail.
 */
export const ScheduleWhen = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("once"),
    /** Milliseconds since the epoch. */
    at: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("every"),
    amount: z.number().int().min(1).max(100_000),
    unit: z.enum(["minutes", "hours"]),
  }),
  z.object({
    kind: z.literal("cron"),
    expression: z.string().trim().min(1).max(120),
    /** An IANA zone such as `Europe/Berlin`; this computer's own when left out. */
    timezone: z.string().trim().min(1).max(80).optional(),
  }),
  z.object({
    kind: z.literal("file"),
    folder: z.string().trim().min(1, "Choose a folder.").max(4096),
    /** Only names like this, such as `*.pdf`. */
    match: z.string().trim().min(1).max(200).optional(),
  }),
  z.object({
    kind: z.literal("github"),
    projectId: z.string().min(1),
    event: GitHubEvent,
  }),
  /** Through the owner's own connection to Gmail. */
  z.object({
    kind: z.literal("mail"),
    /** Only mail that a search as in Gmail finds, such as `from:bank`. */
    match: z.string().trim().min(1).max(300).optional(),
  }),
]);

export type ScheduleWhen = z.infer<typeof ScheduleWhen>;

/** Where a schedule's prompt goes: an existing conversation, or a fresh one (in a section, or on its own) each run. */
export const ScheduleWhere = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("conversation"),
    conversationId: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("fresh"),
    sectionId: z.string().min(1).optional(),
  }),
]);

export type ScheduleWhere = z.infer<typeof ScheduleWhere>;

/** What to do on start with a run that came due while Core was off. A one-off always runs late. */
export const ScheduleMissed = z.enum(["run", "skip"]);

export type ScheduleMissed = z.infer<typeof ScheduleMissed>;

/** When a schedule that repeats switches itself off: after a moment, or after so many runs. */
export const ScheduleEnds = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("date"),
    /** The last moment it may run, in milliseconds since the epoch. */
    at: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("runs"),
    count: z.number().int().min(1).max(100_000),
  }),
]);

export type ScheduleEnds = z.infer<typeof ScheduleEnds>;

/** `POST /api/schedules`. */
export const CreateSchedule = z.object({
  title: z.string().trim().max(120).optional(),
  /** Sent exactly as typed, so `$skill` and `#agent` expand as they do in the message box. */
  prompt: z.string().trim().min(1, "Write the prompt.").max(100_000),
  when: ScheduleWhen,
  where: ScheduleWhere,
  /** Default run. */
  missed: ScheduleMissed.optional(),
  /** Default never. Left out for one that runs once. */
  ends: ScheduleEnds.optional(),
  /** Tells the owner only when there is something: when the answer says more than that there is nothing new. */
  quiet: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export type CreateSchedule = z.infer<typeof CreateSchedule>;

/** `PATCH /api/schedules/:id`. */
export const UpdateSchedule = z.object({
  title: z.string().trim().max(120).optional(),
  prompt: z.string().trim().min(1, "Write the prompt.").max(100_000).optional(),
  when: ScheduleWhen.optional(),
  where: ScheduleWhere.optional(),
  missed: ScheduleMissed.optional(),
  /** Another end counts its runs anew; null takes it away. */
  ends: ScheduleEnds.nullable().optional(),
  quiet: z.boolean().optional(),
  enabled: z.boolean().optional(),
});

export type UpdateSchedule = z.infer<typeof UpdateSchedule>;

/**
 * `PUT /api/agent-defs/schedule`: starts an agent for Athena, with a lasting conversation, and gives it this schedule in
 * place of the one it had. What it finds goes to her.
 */
export const SetAgentSchedule = CreateSchedule.pick({
  prompt: true,
  when: true,
  missed: true,
  ends: true,
}).extend({ name: z.string().min(1).max(64) });

export type SetAgentSchedule = z.infer<typeof SetAgentSchedule>;

/** One run of a schedule: on time, late, or from Run now (`manual`). */
export const ScheduleRun = z.object({
  at: z.number(),
  status: z.enum(["started", "queued", "failed"]),
  error: z.string().optional(),
  manual: z.boolean().optional(),
  /** Where it ran. */
  conversationId: z.number().int().optional(),
  /** When its answer ended. */
  endedAt: z.number().optional(),
  /** Why it was left out; `status` then says nothing. */
  skipped: z.string().optional(),
  /** How many were left out in a row, when more than one; `at` is the last. */
  times: z.number().int().optional(),
  /** A quiet one whose answer has not said yet whether there is something. */
  open: z.boolean().optional(),
  /** A quiet one that found nothing. */
  nothing: z.boolean().optional(),
});

export type ScheduleRun = z.infer<typeof ScheduleRun>;

export const Schedule = z.object({
  id: z.string(),
  title: z.string().optional(),
  prompt: z.string(),
  when: ScheduleWhen,
  where: ScheduleWhere,
  missed: ScheduleMissed,
  ends: ScheduleEnds.optional(),
  /** How many runs counted towards `ends`: its own, not Run now's. */
  ran: z.number().int().optional(),
  /** Why it switched itself off at its end, until it is switched on again. */
  ended: z.string().optional(),
  /** Tells the owner only when there is something. */
  quiet: z.boolean().optional(),
  enabled: z.boolean(),
  createdAt: z.number(),
  /** The next run, or none for one that is off, finished or starts on an event. */
  nextAt: z.number().optional(),
  lastRunAt: z.number().optional(),
  /** Its run is due, and has waited for memory since then. */
  waitsSince: z.number().optional(),
  /** What the last run did: `started`, `queued` (the conversation was busy) or `failed`. */
  lastStatus: z.enum(["started", "queued", "failed"]).optional(),
  lastError: z.string().optional(),
  /** How often in a row it failed: it could not start, or its run ended with an error. */
  failures: z.number().int().optional(),
  /** A one-off that has run. */
  done: z.boolean().optional(),
  /** The studio that brought it, which of the studio's it is, and the fingerprint of what the studio wrote. */
  studio: z
    .object({
      id: z.string(),
      name: z.string(),
      key: z.string(),
      hash: z.string(),
    })
    .optional(),
  /** Its recent runs, newest first, at most ten; Run now's among them. */
  runs: z.array(ScheduleRun).optional(),
});

export type Schedule = z.infer<typeof Schedule>;

export const ScheduleList = z.object({ schedules: z.array(Schedule) });

export type ScheduleList = z.infer<typeof ScheduleList>;

/** Something with a day: a schedule's run, or a date a studio told of. */
export const AgendaItem = z.object({
  at: z.number(),
  /** It is for the whole day of `at`. */
  allDay: z.literal(true).optional(),
  title: z.string(),
  state: z.enum(["planned", "done", "attention"]),
  projectId: z.string().optional(),
  /** Where in the app it is from. */
  open: z.string(),
});

export type AgendaItem = z.infer<typeof AgendaItem>;

/** `GET /api/agenda?days=7`: from today on, in order. What repeats is named once a day. */
export const Agenda = z.object({ items: z.array(AgendaItem) });

export type Agenda = z.infer<typeof Agenda>;
