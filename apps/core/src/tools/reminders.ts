// Reminders: the agent schedules a message to itself for later, on a Durable task that sleeps until then. The sleep is
// stored, so it survives restarts; when it is due the task sends the reminder to the conversation, which answers it
// like any message. The task runs in the background, so the conversation is idle meanwhile; the task panel lists it
// and Stop cancels it. Durable's README, "Sleeping and Waking Up".

import type { Context } from "@earendil-works/chord/context";
import {
  defineExtension,
  defineTask,
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "@earendil-works/pi-durable";
import { num, obj, opt, str } from "@earendil-works/pi-schema";
import { prompts } from "../prompts/registry.ts";
import type { ToolGroupEntry } from "./catalog.ts";

export const REMINDER_TOOL = "schedule_reminder";
export const REMINDER_TASK = "workstation.reminder";
export const REPEATING_TASK = "workstation.repeating-reminder";

/** The shortest gap between repeats: 5 minutes, so a mistake cannot flood a conversation. */
const MIN_EVERY_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Repeat = { everyMs: number } | { dailyAt: string };
type RepeatingInput = { text: string; first: number; repeat: Repeat };

/** The next time after `after`: the gap from the last, or the next day's clock time on Core's machine. */
export function nextTime(repeat: Repeat, last: number, after: number): number {
  if ("everyMs" in repeat) {
    let next = last + repeat.everyMs;
    // After a long stop, skip the missed ones rather than send them all.
    if (next <= after)
      next += Math.ceil((after - next + 1) / repeat.everyMs) * repeat.everyMs;
    return next;
  }
  const [hours, minutes] = repeat.dailyAt.split(":").map(Number);
  const day = new Date(after);
  day.setHours(hours ?? 0, minutes ?? 0, 0, 0);
  let next = day.getTime();
  while (next <= after) {
    const tomorrow = new Date(next + DAY_MS);
    tomorrow.setHours(hours ?? 0, minutes ?? 0, 0, 0);
    next = tomorrow.getTime();
  }
  return next;
}

/** A reminder that comes back until stopped. Each delivery has its own request ID, so a rerun never sends twice. */
export const RepeatingReminder = defineTask<
  RepeatingInput,
  { phase: "wait"; at: number } | { phase: "deliver"; at: number },
  null
>({
  name: REPEATING_TASK,
  version: 1,
  initial: (input) => ({ phase: "wait", at: input.first }),
  phases: {
    wait: (task, runtime, context) =>
      runtime.sleepUntil(
        task.state.checkpoint.at,
        { phase: "deliver", at: task.state.checkpoint.at },
        context,
      ),
    deliver: async (task, runtime, context) => {
      const conversation = await runtime.conversation(
        task.conversationId,
        context,
      );
      await conversation?.submit(
        {
          type: "input",
          content: prompts.text("reminder.delivery", { text: task.input.text }),
          requestId: `reminder:${task.id}:${task.state.checkpoint.at}`,
          whenBusy: "followUp",
        },
        context,
      );
      const at = nextTime(
        task.input.repeat,
        task.state.checkpoint.at,
        runtime.now(),
      );
      await runtime.commit(
        () => ({ status: "running", checkpoint: { phase: "wait", at } }),
        context,
      );
    },
  },
  abort: (_task, runtime, context) =>
    runtime.commit(
      () => ({ status: "terminal", outcome: { status: "aborted" } }),
      context,
    ),
});

/** The longest a reminder may wait: 30 days. */
const MAX_DELAY_MS = 30 * 24 * 60 * 60 * 1000;

type ReminderInput = { text: string; at: number };

export const Reminder = defineTask<
  ReminderInput,
  { phase: "wait" } | { phase: "deliver" },
  null
>({
  name: REMINDER_TASK,
  version: 1,
  initial: () => ({ phase: "wait" }),
  phases: {
    wait: (task, runtime, context) =>
      runtime.sleepUntil(task.input.at, { phase: "deliver" }, context),
    deliver: async (task, runtime, context) => {
      const conversation = await runtime.conversation(
        task.conversationId,
        context,
      );
      // The request ID makes a rerun after a crash find the same message instead of sending it twice.
      await conversation?.submit(
        {
          type: "input",
          content: prompts.text("reminder.delivery", { text: task.input.text }),
          requestId: `reminder:${task.id}`,
          whenBusy: "followUp",
        },
        context,
      );
      await runtime.commit(
        () => ({
          status: "terminal",
          outcome: { status: "completed", result: null },
        }),
        context,
      );
    },
  },
  abort: (_task, runtime, context) =>
    runtime.commit(
      () => ({ status: "terminal", outcome: { status: "aborted" } }),
      context,
    ),
});

export const reminderTool = defineTool({
  name: REMINDER_TOOL,
  description:
    "Schedule a message to yourself in this conversation for later, such as checking on something. Give a delay in seconds or a time (ISO 8601). It arrives as a message you then answer; the owner can cancel it.",
  parameters: obj({
    text: str({ description: "What to do or check when it arrives." }),
    delay_seconds: opt(num({ description: "Seconds from now." })),
    at: opt(
      str({ description: "A time, ISO 8601, such as 2026-12-12T09:00:00Z." }),
    ),
    every_minutes: opt(
      num({
        description:
          "Repeat every this many minutes after the first, at least 5, until the owner stops it.",
      }),
    ),
    daily_at: opt(
      str({
        description:
          "Repeat every day at this local time, HH:MM in 24 hours, until the owner stops it. Needs no delay or time.",
      }),
    ),
  }),
  replay: "safe",
  async execute(args, api, context) {
    const now = api.now();
    if (args.every_minutes !== undefined || args.daily_at !== undefined)
      return repeating(args, api, context);
    const at =
      args.at !== undefined
        ? Date.parse(args.at)
        : args.delay_seconds !== undefined
          ? now + args.delay_seconds * 1000
          : Number.NaN;
    if (!Number.isFinite(at) || at - now > MAX_DELAY_MS)
      return {
        output: [
          {
            type: "text",
            text: "Give a delay in seconds or a valid ISO time, at most 30 days ahead.",
          },
        ],
        isError: true,
      };
    // Kept, so a rerun after a crash schedules the same reminder rather than a later one.
    const due = await api.memo("at", Math.max(at, now), context);
    const taskId = await api.createTask(
      Reminder,
      { text: args.text, at: due },
      {
        ownership: { kind: "conversation" },
        background: true,
        key: "reminder",
      },
      context,
    );
    return {
      output: [
        {
          type: "text",
          text: `Reminder ${taskId} scheduled for ${new Date(due).toISOString()}.`,
        },
      ],
    };
  },
});

type Args = {
  text: string;
  delay_seconds?: number;
  at?: string;
  every_minutes?: number;
  daily_at?: string;
};

const failure = (text: string) => ({
  output: [{ type: "text" as const, text }],
  isError: true,
});

async function repeating(
  args: Args,
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult> {
  const now = api.now();
  let repeat: Repeat;
  if (args.daily_at !== undefined) {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(args.daily_at.trim());
    if (match === null || args.every_minutes !== undefined)
      return failure("Give daily_at as HH:MM, or every_minutes, not both.");
    repeat = { dailyAt: `${match[1]?.padStart(2, "0")}:${match[2]}` };
  } else {
    const every = (args.every_minutes ?? 0) * 60 * 1000;
    if (!Number.isFinite(every) || every < MIN_EVERY_MS || every > MAX_DELAY_MS)
      return failure("every_minutes is at least 5 and at most 30 days.");
    repeat = { everyMs: every };
  }
  const asked =
    args.at !== undefined
      ? Date.parse(args.at)
      : args.delay_seconds !== undefined
        ? now + args.delay_seconds * 1000
        : "everyMs" in repeat
          ? now + repeat.everyMs
          : nextTime(repeat, now, now);
  if (!Number.isFinite(asked) || asked - now > MAX_DELAY_MS)
    return failure("Give a valid first time, at most 30 days ahead.");
  const first = await api.memo("at", Math.max(asked, now), context);
  const taskId = await api.createTask(
    RepeatingReminder,
    { text: args.text, first, repeat },
    {
      ownership: { kind: "conversation" },
      background: true,
      key: "repeating-reminder",
    },
    context,
  );
  const how =
    "everyMs" in repeat
      ? `every ${repeat.everyMs / 60_000} minutes`
      : `daily at ${repeat.dailyAt}`;
  return {
    output: [
      {
        type: "text" as const,
        text: `Repeating reminder ${taskId} scheduled ${how}, first at ${new Date(first).toISOString()}. It repeats until the owner stops it.`,
      },
    ],
  };
}

/** Reminders as a group. Off by default: each one starts an answer later, unattended. */
export function reminderGroup(): ToolGroupEntry {
  return {
    id: "reminders",
    name: "Reminders",
    description: "Let the agent come back to something later.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: REMINDER_TOOL,
        label: "Remind itself",
        description:
          "Schedule a message to itself for a later time, once or repeating.",
        enabledByDefault: false,
      },
    ],
    extension: defineExtension({
      name: "workstation-reminders",
      tools: [reminderTool],
      tasks: [Reminder, RepeatingReminder],
    }),
    registrations: [reminderTool],
  };
}
