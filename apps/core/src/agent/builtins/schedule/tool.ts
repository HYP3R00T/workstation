// The `schedule` tool: an agent makes, lists and cancels schedules in the same store the owner's Schedules page uses.
// It is on by default and asks nothing: the owner switches it off where they do not want agents to schedule. A schedule sends
// its prompt exactly as typed, so `$skill` and `#agent` in it expand when it runs.

import type {
  CreateSchedule,
  GitHubEvent,
  Schedule,
  ScheduleEnds,
  ScheduleWhen,
  ScheduleWhere,
  Workspace,
} from "@workstation/protocol";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import {
  bool,
  int,
  obj,
  oneOf,
  opt,
  str,
} from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";
import { scheduling } from "../lent.ts";
import { isEvent } from "./events.ts";
import { describeWhen } from "./next.ts";
import { ScheduleError } from "./scheduler.ts";

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
  isError: true as const,
});

class Refused extends Error {}

/** The time and zone on this computer, for the model, which does not know either. */
function nowText(): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const pad = (value: number) => String(value).padStart(2, "0");
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())} ${zone}`;
}

/** A time the model wrote: an ISO date and time, in this computer's zone unless it names one. */
function parseAt(value: string): number {
  const at = new Date(value).getTime();
  if (Number.isNaN(at))
    throw new Refused(
      `"${value}" is not a date and time. Use a form like 2026-12-15T09:00.`,
    );
  return at;
}

/** When it switches itself off: the last day or moment, or a number of runs. */
function endsFrom(
  args: { until?: string | undefined; times?: number | undefined },
  once: boolean,
): ScheduleEnds | undefined {
  if (args.until === undefined && args.times === undefined) return undefined;
  if (once) throw new Refused("What runs once has no end: leave it out.");
  if (args.until !== undefined && args.times !== undefined)
    throw new Refused("Give until or times, not both.");
  if (args.times !== undefined) {
    if (args.times < 1) throw new Refused("Give times as 1 or more.");
    return { kind: "runs", count: args.times };
  }
  const until = args.until?.trim() ?? "";
  // A day counts whole.
  const day = /^\d{4}-\d{2}-\d{2}$/.test(until);
  return { kind: "date", at: parseAt(day ? `${until}T23:59:59` : until) };
}

/** Its end, for the list. */
const endText = ({ ends, ran = 0, ended }: Schedule): string =>
  ended !== undefined
    ? `  (${ended})`
    : ends === undefined
      ? ""
      : ends.kind === "date"
        ? `  until ${new Date(ends.at).toISOString()}`
        : `  ${ran} of ${ends.count} runs`;

function whenFrom(args: {
  at?: string | undefined;
  inMinutes?: number | undefined;
  everyMinutes?: number | undefined;
  everyHours?: number | undefined;
  cron?: string | undefined;
  timezone?: string | undefined;
  folder?: string | undefined;
  match?: string | undefined;
  github?: GitHubEvent | undefined;
  mail?: string | undefined;
  projectId?: string | undefined;
}): ScheduleWhen {
  const given = [
    args.at,
    args.inMinutes,
    args.everyMinutes,
    args.everyHours,
    args.cron,
    args.folder,
    args.github,
    args.mail,
  ].filter((value) => value !== undefined);
  if (given.length !== 1)
    throw new Refused(
      "Give exactly one of: at, inMinutes, everyMinutes, everyHours, cron, folder, github or mail.",
    );
  if (args.folder !== undefined)
    return {
      kind: "file",
      folder: args.folder,
      ...(args.match === undefined ? {} : { match: args.match }),
    };
  if (args.github !== undefined) {
    if (args.projectId === undefined)
      throw new Refused("This conversation is in no project.");
    return { kind: "github", projectId: args.projectId, event: args.github };
  }
  if (args.mail !== undefined)
    return {
      kind: "mail",
      ...(args.mail.trim() === "" ? {} : { match: args.mail }),
    };
  if (args.at !== undefined) return { kind: "once", at: parseAt(args.at) };
  // Counted from the moment of the call: the model does not know what time it is.
  if (args.inMinutes !== undefined)
    return { kind: "once", at: Date.now() + args.inMinutes * 60_000 };
  if (args.everyMinutes !== undefined)
    return { kind: "every", amount: args.everyMinutes, unit: "minutes" };
  if (args.everyHours !== undefined)
    return { kind: "every", amount: args.everyHours, unit: "hours" };
  return {
    kind: "cron",
    expression: args.cron ?? "",
    ...(args.timezone === undefined ? {} : { timezone: args.timezone }),
  };
}

/** Where the prompt goes. Default: a one-off comes back to the asking conversation, a repeating one starts afresh. */
function whereFrom(
  workspace: Workspace,
  caller: number,
  once: boolean,
  choice: string | undefined,
  section: string | undefined,
): ScheduleWhere {
  const here = once ? "here" : "new";
  const where = choice ?? here;
  if (where === "here") return { kind: "conversation", conversationId: caller };
  if (section === undefined) {
    const own = workspace.conversations.find((item) => item.id === caller);
    return {
      kind: "fresh",
      ...(own?.sectionId === undefined ? {} : { sectionId: own.sectionId }),
    };
  }
  const wanted = section.trim().toLowerCase();
  const found = workspace.sections.filter(
    (item) => item.id === section.trim() || item.name.toLowerCase() === wanted,
  );
  if (found.length === 0)
    throw new Refused(`No section "${section}". Name one of the sections.`);
  if (found.length > 1)
    throw new Refused(
      `More than one section is called "${section}"; use its id: ${found.map((item) => item.id).join(", ")}.`,
    );
  return { kind: "fresh", sectionId: found[0]?.id as string };
}

const show = (item: Schedule): string => {
  const next =
    item.done === true
      ? "done"
      : !item.enabled
        ? item.ended === undefined
          ? "off"
          : "ended"
        : item.nextAt === undefined
          ? isEvent(item.when)
            ? "watching"
            : "no next time"
          : `next ${new Date(item.nextAt).toISOString()}`;
  const where =
    item.where.kind === "conversation"
      ? `conversation ${item.where.conversationId}`
      : `a new conversation${item.where.sectionId === undefined ? "" : ` in section ${item.where.sectionId}`}`;
  return `${item.id}  ${describeWhen(item.when)}  ${next}${endText(item)}${item.quiet === true ? "  quiet" : ""}  to ${where}  "${item.prompt.slice(0, 80)}"${item.lastStatus === "failed" ? `  (last run failed: ${item.lastError ?? "unknown"})` : ""}`;
};

const scheduleTool = defineTool({
  name: "schedule",
  deferred: true,
  description:
    'Schedule a prompt to be sent later or on a repeat: a reminder, a check, a regular report, or work that starts when a file appears, mail comes or something happens on GitHub. For "remind me" and "every morning". action "create" needs the prompt and exactly one rule: inMinutes (once, that many minutes from now: use this for "in a minute" or "in an hour", you do not know the current time), at (once, a date and time such as 2026-12-15T09:00 in this computer\'s time zone; only when the person gave the exact time), everyMinutes, everyHours, cron (five fields, with an optional timezone), folder (a new file in it, with match such as *.pdf), github (a new issue, pull request, comment by someone else or failed check in this project\'s repository), or mail (new mail in the person\'s connected Gmail; it stays off until the person switches it on under Schedules); what is new is added to the prompt. The prompt is sent exactly as written when it is due, so it may use $skill and #agent. A one-off goes back to this conversation by default; a repeating one starts a fresh conversation each time (in this conversation\'s section, or the one named). Set where "here" or "new" to choose. If the conversation is busy when it fires, the prompt waits and runs after; while its own last run still works, a run is left out. A repeating one can end by itself: until (a last day) or times (a number of runs), for "every day this week" or "check it five times". quiet tells the person only when a run finds something: use it for a watch, not for a report they asked for each time. action "list" shows every schedule; "cancel" removes one by id.',
  parameters: obj({
    action: oneOf(["create", "list", "cancel"]),
    prompt: opt(str({ description: "create: the message to send when due." })),
    title: opt(str({ description: "create: a short name for the schedule." })),
    inMinutes: opt(
      int({ description: "create: once, this many minutes from now." }),
    ),
    at: opt(
      str({ description: "create: when, once, such as 2026-12-15T09:00." }),
    ),
    everyMinutes: opt(int({ description: "create: repeat every N minutes." })),
    everyHours: opt(int({ description: "create: repeat every N hours." })),
    cron: opt(
      str({
        description:
          'create: five fields, minute hour day-of-month month day-of-week, such as "0 9 * * 1-5".',
      }),
    ),
    timezone: opt(
      str({
        description: "create, with cron: an IANA zone such as Europe/Berlin.",
      }),
    ),
    folder: opt(str({ description: "create: the folder to watch." })),
    match: opt(
      str({ description: "create, with folder: only names like this." }),
    ),
    github: opt(
      oneOf(["issue", "pull", "comment", "check"], {
        description: "create: what on GitHub starts it.",
      }),
    ),
    mail: opt(
      str({
        description:
          "create: only mail this Gmail search finds, such as from:bank; empty for all.",
      }),
    ),
    where: opt(
      oneOf(["here", "new"], {
        description:
          "create: send to this conversation, or start a new one each time.",
      }),
    ),
    section: opt(
      str({
        description:
          'create, with where "new": the section (name or id) the new conversations go in.',
      }),
    ),
    missed: opt(
      oneOf(["run", "skip"], {
        description:
          "create: if Core was off when it was due, run once late (default) or skip.",
      }),
    ),
    until: opt(
      str({
        description:
          "create, repeating: the last day it runs, such as 2026-12-31, or a date and time.",
      }),
    ),
    times: opt(
      int({
        description: "create, repeating: switch it off after this many runs.",
      }),
    ),
    quiet: opt(
      bool({
        description:
          "create: tell the person only when a run finds something, for a regular look that mostly finds nothing. The run is told how to say that there is nothing, so leave that out of the prompt.",
      }),
    ),
    id: opt(str({ description: "cancel: the schedule's id from list." })),
  }),
  replay: "unsafe",
  execute: async (args, api) => {
    const scheduler = scheduling.scheduler;
    const workspace = scheduling.workspace;
    if (scheduler === undefined || workspace === undefined)
      return refusal("Scheduling is not running.");
    try {
      if (args.action === "list") {
        const all = scheduler.list();
        return text(
          `Now: ${nowText()}\n${all.map(show).join("\n") || "No schedules."}`,
        );
      }
      if (args.action === "cancel") {
        if (args.id === undefined) throw new Refused("Give the schedule's id.");
        await scheduler.remove(args.id.trim());
        return text(`Cancelled schedule ${args.id.trim()}.`);
      }
      if (args.prompt === undefined || args.prompt.trim() === "")
        throw new Refused("Give the prompt to send.");
      const own = workspace();
      const section = own.conversations.find(
        (item) => item.id === api.conversationId,
      )?.sectionId;
      const projectId = own.sections.find(
        (item) => item.id === section,
      )?.projectId;
      const when = whenFrom({ ...args, projectId });
      const ends = endsFrom(args, when.kind === "once");
      const input: CreateSchedule = {
        prompt: args.prompt.trim(),
        when,
        where: whereFrom(
          own,
          api.conversationId,
          when.kind === "once",
          args.where,
          args.section,
        ),
        ...(args.title === undefined ? {} : { title: args.title }),
        ...(args.missed === undefined ? {} : { missed: args.missed }),
        ...(ends === undefined ? {} : { ends }),
        ...(args.quiet === true ? { quiet: true } : {}),
        // It reads their mail by itself, and anyone who writes to them starts it: that is theirs to switch on.
        ...(when.kind === "mail" ? { enabled: false } : {}),
      };
      const made = await scheduler.create(input);
      return text(
        `${made.enabled ? "Scheduled." : "Made, and off. Tell the person: it reads their mail by itself, so they switch it on under Schedules."} ${show(made)}\nNow: ${nowText()}`,
      );
    } catch (error) {
      if (error instanceof ScheduleError && /passed/.test(error.message))
        return refusal(
          `${error.message} It is now ${nowText()}. For a time relative to now, use inMinutes.`,
        );
      if (error instanceof Refused || error instanceof ScheduleError)
        return refusal(error.message);
      return refusal(
        error instanceof Error ? error.message : "That did not work.",
      );
    }
  },
});

export function scheduleGroup(): ToolGroupEntry {
  return {
    id: "schedule",
    name: "Schedules",
    description:
      "Send a prompt later or on a repeat: reminders, regular checks and reports. The owner sees and manages them on the Schedules page.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: "schedule",
        label: "Schedule",
        description: "Create, list or cancel scheduled prompts.",
        enabledByDefault: true,
        card: {
          use: "Something to do later, on a repeat, or when a file, mail or GitHub event comes.",
          avoid: "Waiting a few minutes inside this answer: wait.",
          with: ["wait"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-schedule",
      tools: [scheduleTool],
    }),
    registrations: [scheduleTool],
  };
}
