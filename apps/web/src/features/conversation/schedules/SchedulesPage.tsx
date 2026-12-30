// The Schedules page: the coming week as a strip with a mark at each run, every schedule Core keeps (the owner's and
// an agent's) as a row with its next time and an on/off switch, and the chosen one in a panel on the right with its
// rule, its prompt, its last run, and edit and delete. A schedule sends its prompt exactly as typed (so `$skill` and `#agent` expand)
// into a conversation, or into a fresh one each run.
import type { Schedule, Workspace } from "@workstation/protocol";
import {
  Button,
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Hint,
  PageHeader,
  StatusIcon,
  Switch,
} from "@workstation/ui";
import {
  AlertTriangleIcon,
  ClockIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { chosenSchedule } from "./chosen-schedule.ts";
import {
  endsText,
  friendlyTime,
  missedText,
  nextText,
  onEvent,
  runText,
  whenText,
} from "./form.ts";
import { ScheduleDialog } from "./ScheduleDialog.tsx";
import { useSchedules } from "./use-schedules.ts";

const DAY = 86_400_000;

function dayStart(at: number): number {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Its runs in the window [from, to): a one-off's time, an interval's steps from its next run, a cron's next run. */
function runsBetween(schedule: Schedule, from: number, to: number): number[] {
  if (!schedule.enabled || schedule.done === true) return [];
  const next = schedule.nextAt;
  if (next === undefined) return [];
  if (schedule.when.kind !== "every")
    return next >= from && next < to ? [next] : [];
  const step =
    schedule.when.amount *
    (schedule.when.unit === "minutes" ? 60_000 : 3_600_000);
  const { ends, ran = 0 } = schedule;
  const last =
    ends === undefined
      ? to
      : ends.kind === "date"
        ? ends.at
        : next + (ends.count - ran - 1) * step;
  const runs: number[] = [];
  // At most a few marks a day: a schedule every few minutes would fill the strip.
  for (
    let at = next;
    at < to && at <= last && runs.length < 28;
    at += Math.max(step, DAY / 4)
  )
    if (at >= from) runs.push(at);
  return runs;
}

const HUES = ["bg-warning", "bg-review", "bg-success", "bg-info"];

export function SchedulesPage({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const store = useSchedules();
  // Relative times ("in 3 min") move on without a refetch.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);
  const [editing, setEditing] = useState<{ schedule?: Schedule }>();
  const chosenId = chosenSchedule.use();
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const schedules = store.schedules ?? [];
  const chosen = schedules.find((item) => item.id === chosenId) ?? schedules[0];
  const place = (schedule: Schedule): string => {
    if (schedule.where.kind === "conversation") {
      const id = schedule.where.conversationId;
      if (id === workspace?.coordinator) return workspace.profile.name;
      return (
        workspace?.conversations.find((item) => item.id === id)?.title ??
        `Conversation ${id} (gone)`
      );
    }
    const section = workspace?.sections.find(
      (item) =>
        item.id === (schedule.where as { sectionId?: string }).sectionId,
    );
    return section === undefined
      ? "A new conversation"
      : `New in ${section.name}`;
  };
  const today = dayStart(now);
  const days = Array.from({ length: 7 }, (_, index) => today + index * DAY);
  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          trail={["Schedules"]}
          actions={
            <Button size="sm" onClick={() => setEditing({})}>
              <PlusIcon />
              New schedule
            </Button>
          }
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-5">
          {store.problem === undefined ? null : (
            <p className="pb-3 text-sm text-destructive">{store.problem}</p>
          )}
          <section
            aria-label="The coming week"
            className="grid grid-cols-7 gap-1.5 pb-5"
          >
            {days.map((day, index) => (
              <div key={day} className="flex flex-col gap-1">
                <div
                  className={cn(
                    "relative h-12 rounded-lg bg-muted/60",
                    index === 0 && "bg-info/10 ring-1 ring-info/40",
                  )}
                >
                  {schedules.flatMap((schedule, order) =>
                    runsBetween(schedule, day, day + DAY).map((at) => (
                      <Hint
                        key={`${schedule.id}-${at}`}
                        label={`${schedule.title ?? schedule.prompt} · ${friendlyTime(at, now)}`}
                        render={
                          <button
                            aria-label={`${schedule.title ?? schedule.prompt} · ${friendlyTime(at, now)}`}
                            type="button"
                            onClick={() => chosenSchedule.set(schedule.id)}
                            className={cn(
                              "absolute top-2.5 bottom-2.5 w-1.5 -translate-x-1/2 rounded-full",
                              HUES[order % HUES.length],
                              chosen?.id === schedule.id
                                ? "opacity-100"
                                : "opacity-70",
                            )}
                            style={{ left: `${((at - day) / DAY) * 100}%` }}
                          />
                        }
                      />
                    )),
                  )}
                  {index === 0 ? (
                    <span
                      aria-hidden
                      className="absolute top-0 bottom-0 w-px bg-info"
                      style={{ left: `${((now - day) / DAY) * 100}%` }}
                    />
                  ) : null}
                </div>
                <span
                  className={cn(
                    "text-xs",
                    index === 0 ? "font-semibold" : "text-muted-foreground",
                  )}
                >
                  {index === 0
                    ? "Today"
                    : new Date(day).toLocaleDateString([], {
                        weekday: "short",
                      })}
                </span>
              </div>
            ))}
          </section>
          {schedules.length === 0 && store.schedules !== undefined ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ClockIcon />
                </EmptyMedia>
                <EmptyTitle>No schedules</EmptyTitle>
                <EmptyDescription>
                  Make one with New schedule, or ask an agent to run something
                  on a schedule.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col overflow-hidden rounded-xl bg-card">
              {schedules.map((schedule, order) => {
                const on = schedule.enabled && schedule.done !== true;
                const failed = schedule.lastStatus === "failed";
                return (
                  <li key={schedule.id}>
                    <div
                      className={cn(
                        "flex items-center gap-3 px-3 py-2.5",
                        chosen?.id === schedule.id && "bg-muted/70",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => chosenSchedule.set(schedule.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span
                          className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-lg [&_svg]:size-4",
                            failed
                              ? "bg-destructive/12 text-destructive"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          {failed ? (
                            <AlertTriangleIcon />
                          ) : (
                            <span
                              className={cn(
                                "size-2 rounded-full",
                                HUES[order % HUES.length],
                              )}
                            />
                          )}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span
                            className={cn(
                              "truncate text-sm",
                              !on && "text-muted-foreground",
                            )}
                          >
                            {schedule.title ?? schedule.prompt}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            {schedule.studio === undefined
                              ? ""
                              : `${schedule.studio.name} · `}
                            {place(schedule)} · {whenText(schedule.when)}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "shrink-0 text-xs",
                            failed
                              ? "text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {failed ? "failed last time · " : ""}
                          {nextText(schedule, now)}
                        </span>
                      </button>
                      <Switch
                        size="sm"
                        aria-label={on ? "Switch off" : "Switch on"}
                        checked={on}
                        disabled={
                          schedule.done === true &&
                          schedule.when.kind === "once"
                        }
                        onCheckedChange={(enabled) =>
                          void store.update(schedule.id, { enabled })
                        }
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      {chosen === undefined ? null : (
        <aside
          aria-label={chosen.title ?? "Schedule"}
          className="flex w-[22rem] shrink-0 flex-col bg-sidebar"
        >
          <header className="flex flex-col gap-0.5 px-4 pt-4 pb-3">
            <h2 className="text-sm font-semibold">
              {chosen.title ?? "Schedule"}
            </h2>
            <p className="text-xs text-muted-foreground">
              goes to {place(chosen)}
            </p>
          </header>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4 text-sm">
            <Field title="When">
              <p>{whenText(chosen.when)}</p>
              <p className="text-xs text-muted-foreground">
                {onEvent(chosen.when) ? "" : "Next: "}
                {nextText(chosen, now)}
                {missedText(chosen) === undefined
                  ? ""
                  : ` · ${missedText(chosen)}`}
                {endsText(chosen) === undefined ? "" : ` · ${endsText(chosen)}`}
                {chosen.quiet === true ? " · Tells only what is new" : ""}
              </p>
            </Field>
            <Field title="What to do">
              <p className="rounded-lg bg-background/60 p-3 text-sm whitespace-pre-wrap">
                {chosen.prompt}
              </p>
            </Field>
            <Field title="Recent runs">
              {(chosen.runs ?? []).length === 0 &&
              chosen.lastRunAt === undefined ? (
                <p className="text-xs text-muted-foreground">Not yet.</p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {(chosen.runs !== undefined && chosen.runs.length > 0
                    ? [...chosen.runs].reverse()
                    : [
                        {
                          at: chosen.lastRunAt ?? 0,
                          status: chosen.lastStatus ?? "started",
                          ...(chosen.lastError === undefined
                            ? {}
                            : { error: chosen.lastError }),
                        },
                      ]
                  ).map((run) => (
                    <li
                      key={run.at}
                      className="flex items-center gap-1.5 text-xs"
                    >
                      <StatusIcon
                        status={
                          "skipped" in run && run.skipped !== undefined
                            ? "stopped"
                            : run.status === "failed"
                              ? "failed"
                              : "done"
                        }
                      />
                      <span className="min-w-0 truncate">
                        {[friendlyTime(run.at, now), runText(run)]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Field>
          </div>
          <footer className="flex items-center gap-2 px-4 pb-4">
            {confirming ? (
              <>
                <span className="flex-1 text-xs text-muted-foreground">
                  Delete it?
                </span>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    setConfirming(false);
                    void store.remove(chosen.id);
                  }}
                >
                  Delete
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirming(false)}
                >
                  Keep
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Delete"
                  onClick={() => setConfirming(true)}
                >
                  <TrashIcon />
                </Button>
                <span className="flex-1" />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={running}
                  onClick={() => {
                    setRunning(true);
                    void store.runNow(chosen.id).then(() => setRunning(false));
                  }}
                >
                  <PlayIcon />
                  Run now
                </Button>
                <Button
                  size="sm"
                  onClick={() => setEditing({ schedule: chosen })}
                >
                  <PencilIcon />
                  Edit
                </Button>
              </>
            )}
          </footer>
        </aside>
      )}
      <ScheduleDialog
        // A fresh form for every opening.
        key={
          editing?.schedule?.id ?? (editing === undefined ? "closed" : "new")
        }
        open={editing !== undefined}
        {...(editing?.schedule === undefined
          ? {}
          : { schedule: editing.schedule })}
        workspace={workspace}
        onClose={() => setEditing(undefined)}
        onSave={async (input) => {
          const error =
            editing?.schedule === undefined
              ? await store.create(input)
              : await store.update(editing.schedule.id, input);
          if (error === undefined) setEditing(undefined);
          return error;
        }}
      />
    </div>
  );
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}
