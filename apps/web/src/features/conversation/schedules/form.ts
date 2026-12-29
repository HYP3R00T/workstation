// The Schedules form as plain data: what the owner fills in, and how it becomes a request (or a message saying what to
// fix). Kept apart from the page so it can be tested without a browser.
import {
  type CreateSchedule,
  cronWords,
  type GitHubEvent,
  type Schedule,
  type ScheduleEnds,
  type ScheduleRun,
  type ScheduleWhen,
} from "@workstation/protocol";

export type FormState = {
  title: string;
  prompt: string;
  kind: ScheduleWhen["kind"];
  /** A `datetime-local` value: this computer's time, `2026-12-15T09:00`. */
  at: string;
  amount: string;
  unit: "minutes" | "hours";
  cron: string;
  timezone: string;
  folder: string;
  match: string;
  /** Which mail, as one searches in Gmail. */
  search: string;
  projectId: string;
  event: GitHubEvent;
  target: "conversation" | "fresh";
  conversationId: string;
  /** "" is outside every project. */
  sectionId: string;
  missed: "run" | "skip";
  ends: "never" | "date" | "runs";
  /** The last day, `2026-12-31`. */
  until: string;
  count: string;
  quiet: boolean;
};

/** What the form asks for, for a new schedule and for a changed one alike. */
export type ScheduleRequest = Omit<CreateSchedule, "ends"> & {
  /** Null: it has no end, also when it had one. */
  ends: ScheduleEnds | null;
};

const pad = (value: number) => String(value).padStart(2, "0");

/** A `datetime-local` value for an instant, in this computer's time. */
function localValue(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function emptyForm(now: number, timezone: string): FormState {
  return {
    title: "",
    prompt: "",
    kind: "every",
    at: localValue(now + 60 * 60_000),
    amount: "1",
    unit: "hours",
    cron: "0 9 * * 1-5",
    timezone,
    folder: "",
    match: "",
    search: "",
    projectId: "",
    event: "issue",
    target: "fresh",
    conversationId: "",
    sectionId: "",
    missed: "run",
    ends: "never",
    until: localValue(now + 7 * 86_400_000).slice(0, 10),
    count: "10",
    quiet: false,
  };
}

export function formOf(schedule: Schedule, timezone: string): FormState {
  const base = emptyForm(schedule.createdAt, timezone);
  return {
    ...base,
    title: schedule.title ?? "",
    prompt: schedule.prompt,
    kind: schedule.when.kind,
    ...(schedule.when.kind === "once"
      ? { at: localValue(schedule.when.at) }
      : {}),
    ...(schedule.when.kind === "every"
      ? { amount: String(schedule.when.amount), unit: schedule.when.unit }
      : {}),
    ...(schedule.when.kind === "cron"
      ? {
          cron: schedule.when.expression,
          timezone: schedule.when.timezone ?? timezone,
        }
      : {}),
    ...(schedule.when.kind === "file"
      ? { folder: schedule.when.folder, match: schedule.when.match ?? "" }
      : {}),
    ...(schedule.when.kind === "github"
      ? { projectId: schedule.when.projectId, event: schedule.when.event }
      : {}),
    ...(schedule.when.kind === "mail"
      ? { search: schedule.when.match ?? "" }
      : {}),
    target: schedule.where.kind,
    conversationId:
      schedule.where.kind === "conversation"
        ? String(schedule.where.conversationId)
        : "",
    sectionId:
      schedule.where.kind === "fresh" ? (schedule.where.sectionId ?? "") : "",
    missed: schedule.missed,
    quiet: schedule.quiet === true,
    ...(schedule.ends === undefined
      ? {}
      : schedule.ends.kind === "date"
        ? {
            ends: "date" as const,
            until: localValue(schedule.ends.at).slice(0, 10),
          }
        : { ends: "runs" as const, count: String(schedule.ends.count) }),
  };
}

/** The time rule a form describes, or what is wrong with it. */
export function whenOf(form: FormState): ScheduleWhen | { error: string } {
  if (form.kind === "once") {
    const at = new Date(form.at).getTime();
    if (form.at === "" || Number.isNaN(at))
      return { error: "Choose a date and time." };
    return { kind: "once", at };
  }
  if (form.kind === "every") {
    const amount = Number(form.amount);
    if (!Number.isInteger(amount) || amount < 1)
      return { error: "Repeat every a whole number, at least 1." };
    return { kind: "every", amount, unit: form.unit };
  }
  if (form.kind === "file") {
    if (form.folder.trim() === "") return { error: "Choose a folder." };
    return {
      kind: "file",
      folder: form.folder.trim(),
      ...(form.match.trim() === "" ? {} : { match: form.match.trim() }),
    };
  }
  if (form.kind === "github") {
    if (form.projectId === "") return { error: "Choose a project." };
    return { kind: "github", projectId: form.projectId, event: form.event };
  }
  if (form.kind === "mail")
    return {
      kind: "mail",
      ...(form.search.trim() === "" ? {} : { match: form.search.trim() }),
    };
  if (form.cron.trim() === "") return { error: "Write the cron expression." };
  return {
    kind: "cron",
    expression: form.cron.trim(),
    ...(form.timezone.trim() === "" ? {} : { timezone: form.timezone.trim() }),
  };
}

/** The end a form describes, or what is wrong with it. */
function endsOf(form: FormState): ScheduleEnds | null | { error: string } {
  if (form.kind === "once" || (form.ends !== "date" && form.ends !== "runs"))
    return null;
  if (form.ends === "runs") {
    const count = Number(form.count);
    return Number.isInteger(count) && count >= 1
      ? { kind: "runs", count }
      : { error: "End after a whole number of runs, at least 1." };
  }
  // The day counts whole.
  const at = new Date(`${form.until}T23:59:59.999`).getTime();
  return Number.isNaN(at)
    ? { error: "Choose the last day." }
    : { kind: "date", at };
}

/** The request for a form, or what is wrong with it. */
export function requestOf(
  form: FormState,
): ScheduleRequest | { error: string } {
  if (form.prompt.trim() === "") return { error: "Write the prompt." };
  const when = whenOf(form);
  if ("error" in when) return when;
  const ends = endsOf(form);
  if (ends !== null && "error" in ends) return ends;
  let where: CreateSchedule["where"];
  if (form.target === "conversation") {
    const id = Number(form.conversationId);
    if (!Number.isInteger(id) || id < 1)
      return { error: "Choose a conversation." };
    where = { kind: "conversation", conversationId: id };
  } else {
    where = {
      kind: "fresh",
      ...(form.sectionId === "" ? {} : { sectionId: form.sectionId }),
    };
  }
  return {
    ...(form.title.trim() === "" ? {} : { title: form.title.trim() }),
    prompt: form.prompt.trim(),
    when,
    where,
    // A one-off always runs late, so the choice only matters for the others.
    missed: form.missed,
    ends,
    quiet: form.quiet === true,
  };
}

const clock = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const dayStart = (at: number) => {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

/** A time the way a person says it: "in 3 min", "Today 10:44 AM", "Tomorrow 9:00 AM", "Mon 9:00 AM", or a date. */
export function friendlyTime(at: number, now: number): string {
  const diff = at - now;
  const minutes = Math.round(Math.abs(diff) / 60_000);
  if (Math.abs(diff) < 60_000)
    return diff >= 0 ? "in under a minute" : "just now";
  if (minutes < 60)
    return diff > 0 ? `in ${minutes} min` : `${minutes} min ago`;
  const days = Math.round((dayStart(at) - dayStart(now)) / 86_400_000);
  if (days === 0) return `Today ${clock(at)}`;
  if (days === 1) return `Tomorrow ${clock(at)}`;
  if (days === -1) return `Yesterday ${clock(at)}`;
  if (days > 1 && days < 7)
    return `${new Date(at).toLocaleDateString([], { weekday: "short" })} ${clock(at)}`;
  return `${new Date(at).toLocaleDateString([], { month: "short", day: "numeric", year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" })} ${clock(at)}`;
}

/** What on GitHub starts a schedule, by name. */
export const GITHUB_EVENTS: Record<GitHubEvent, string> = {
  issue: "New issue",
  pull: "New pull request",
  comment: "Comment by someone else",
  check: "Failed check",
};

/** Whether it starts on an event, and so has no next time. */
export const onEvent = (when: ScheduleWhen): boolean =>
  when.kind === "file" || when.kind === "github" || when.kind === "mail";

/** The rule in short words for a card. A one-off's time is shown as its next time instead. */
export function whenText(when: ScheduleWhen): string {
  if (when.kind === "once") return "Once";
  if (when.kind === "every")
    return when.amount === 1
      ? `Every ${when.unit.slice(0, -1)}`
      : `Every ${when.amount} ${when.unit}`;
  if (when.kind === "file")
    return `New ${when.match ?? "file"} in ${when.folder.split("/").findLast((part) => part !== "") ?? "/"}`;
  if (when.kind === "github") return GITHUB_EVENTS[when.event];
  if (when.kind === "mail")
    return when.match === undefined ? "New mail" : `New mail, ${when.match}`;
  const words = cronWords(when.expression);
  return `${words === undefined ? `Cron ${when.expression}` : words.charAt(0).toUpperCase() + words.slice(1)}${when.timezone === undefined ? "" : `, ${when.timezone}`}`;
}

/** What happens to a run that came due while Core was off. A one-off always runs late. */
export function missedText(schedule: Schedule): string | undefined {
  if (schedule.when.kind === "once") return undefined;
  if (onEvent(schedule.when))
    return schedule.missed === "run"
      ? "Catches up after a break"
      : "Skips what it missed";
  return schedule.missed === "run"
    ? "Runs once if missed"
    : "Skipped if missed";
}

/** When it ends by itself, or that it has. */
export function endsText({ ends, ran = 0 }: Schedule): string | undefined {
  if (ends === undefined) return undefined;
  if (ends.kind === "runs") return `${ran} of ${ends.count} runs`;
  return `Until ${new Date(ends.at).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`;
}

/** What came of a run, beside its time. */
export function runText(run: ScheduleRun): string {
  if (run.skipped !== undefined)
    return `Skipped${run.times === undefined ? "" : ` ${run.times} times`}: ${run.skipped}`;
  return [
    run.manual === true ? "run by hand" : undefined,
    run.status === "queued" ? "waited for the conversation" : undefined,
    run.nothing === true ? "nothing new" : undefined,
    run.error,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}

/** When it runs next, or why it does not. */
export function nextText(schedule: Schedule, now: number): string {
  if (schedule.done === true) return "Done";
  if (!schedule.enabled) return schedule.ended === undefined ? "Off" : "Ended";
  if (schedule.waitsSince !== undefined) return "Waiting for memory";
  if (onEvent(schedule.when)) return "Watching";
  return schedule.nextAt === undefined
    ? "No next time"
    : friendlyTime(schedule.nextAt, now);
}
