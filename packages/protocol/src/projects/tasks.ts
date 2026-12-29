// What the owner decided to do and what they parked for later: one list, kept by Core, for them and their assistant.
import { z } from "zod";
import { ConversationId } from "../base.ts";

/** `task`: decided. `idea`: parked for later, without a date. */
export const TaskKind = z.enum(["task", "idea"]);

export type TaskKind = z.infer<typeof TaskKind>;

const Text = z.string().trim().min(1).max(500);

export const TaskItem = z.object({
  id: z.string(),
  kind: TaskKind,
  text: Text,
  /** The project it belongs to, whose Lead starts it. */
  projectId: z.string().optional(),
  /** Where it was said. */
  conversationId: ConversationId.optional(),
  /** When it was added or parked. */
  at: z.number(),
  /** When it was finished. */
  done: z.number().optional(),
});

export type TaskItem = z.infer<typeof TaskItem>;

/** A task the daily brief thinks of. It is one only once the owner adds it. */
export const TaskSuggestion = TaskItem.pick({
  id: true,
  text: true,
  projectId: true,
  conversationId: true,
});

export type TaskSuggestion = z.infer<typeof TaskSuggestion>;

/** What a small model makes of the day, once a day (conversation/coordinators/daily-brief.ts). */
export const DailyBrief = z.object({
  at: z.number(),
  /** The keys of what needs the owner, as Home has them, best first. */
  order: z.array(z.string()),
  /** What the assistant says on Home while `key` is still there: a key of `order`, or a task's ID. */
  start: z
    .object({ key: z.string(), line: z.string(), why: z.string() })
    .optional(),
  suggestions: z.array(TaskSuggestion),
});

export type DailyBrief = z.infer<typeof DailyBrief>;

/** `GET /api/tasks`, and the event `tasks`. In the order they came. */
export const TaskState = z.object({
  items: z.array(TaskItem),
  brief: DailyBrief.optional(),
});

export type TaskState = z.infer<typeof TaskState>;

/** `POST /api/tasks`. */
export const NewTask = TaskItem.pick({
  kind: true,
  text: true,
  projectId: true,
  conversationId: true,
});

export type NewTask = z.infer<typeof NewTask>;

/** `POST /api/tasks/suggestions/:id`: takes it into the list, or never hears of it again. */
export const AnswerSuggestion = z.object({ add: z.boolean() });

/** `PATCH /api/tasks/:id`. */
export const ChangeTask = z.object({
  kind: TaskKind.optional(),
  text: Text.optional(),
  done: z.boolean().optional(),
});

export type ChangeTask = z.infer<typeof ChangeTask>;
