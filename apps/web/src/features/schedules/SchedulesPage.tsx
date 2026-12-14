// The Schedules page: every schedule Core keeps, the owner's and an agent's, with its next time, an on/off switch, edit
// and delete, and the form to make one. A schedule sends its prompt exactly as typed (so `$skill` and `#agent` expand)
// into a conversation, or into a fresh one each run.
import type { Schedule, Workspace } from "@workstation/protocol";
import { Button, cn, Switch } from "@workstation/ui";
import {
  AlertTriangleIcon,
  CalendarClockIcon,
  CheckIcon,
  ClockIcon,
  HistoryIcon,
  MessageSquarePlusIcon,
  MessageSquareTextIcon,
  PencilIcon,
  PlusIcon,
  RepeatIcon,
  SkipForwardIcon,
  TrashIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { friendlyTime, missedText, nextText, whenText } from "./form.ts";
import { ScheduleDialog } from "./ScheduleDialog.tsx";
import { useSchedules } from "./use-schedules.ts";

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
  const place = (schedule: Schedule): string => {
    if (schedule.where.kind === "conversation") {
      const id = schedule.where.conversationId;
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
  return (
    <div className="flex w-full flex-col gap-4 p-5">
      <div className="flex items-center gap-2">
        <ClockIcon className="size-5 text-muted-foreground" />
        <h1 className="flex-1 text-base font-medium">Schedules</h1>
        <Button
          variant="ghost"
          size="icon"
          aria-label="New schedule"
          title="New schedule"
          onClick={() => setEditing({})}
        >
          <PlusIcon />
        </Button>
      </div>
      {store.problem === undefined ? null : (
        <p className="text-sm text-destructive">{store.problem}</p>
      )}
      {store.schedules?.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-16 text-center">
          <span className="grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground">
            <ClockIcon className="size-5" />
          </span>
          <p className="text-sm font-medium">No schedules</p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Create one with +, or ask an agent to schedule a prompt.
          </p>
        </div>
      ) : null}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(21rem,1fr))] gap-3">
        {(store.schedules ?? []).map((schedule) => (
          <li key={schedule.id} className="flex">
            <ScheduleCard
              schedule={schedule}
              place={place(schedule)}
              now={now}
              onToggle={(enabled) =>
                void store.update(schedule.id, { enabled })
              }
              onEdit={() => setEditing({ schedule })}
              onDelete={() => void store.remove(schedule.id)}
            />
          </li>
        ))}
      </ul>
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

/** One schedule as a card: name and switch on top, the prompt under it, small chips for the details, actions below. */
function ScheduleCard({
  schedule,
  place,
  now,
  onToggle,
  onEdit,
  onDelete,
}: {
  schedule: Schedule;
  place: string;
  now: number;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const finished = schedule.done === true;
  const on = schedule.enabled && !finished;
  const failed = schedule.lastStatus === "failed";
  const missed = missedText(schedule);
  const exact = (at: number) => new Date(at).toLocaleString();
  return (
    <article
      className={cn(
        "flex w-full flex-col gap-3 rounded-xl bg-muted/50 p-4 transition-colors hover:bg-muted/70",
        !on && !failed && "opacity-60",
        failed && "ring-1 ring-destructive/40",
      )}
    >
      <div className="flex items-center gap-3">
        <h2
          className="min-w-0 flex-1 truncate text-sm font-semibold"
          title={schedule.title ?? schedule.prompt}
        >
          {schedule.title ?? schedule.prompt}
        </h2>
        <Switch
          aria-label={on ? "Switch off" : "Switch on"}
          title={on ? "Switch off" : "Switch on"}
          checked={on}
          disabled={finished && schedule.when.kind === "once"}
          onCheckedChange={onToggle}
        />
      </div>
      {schedule.title === undefined ? null : (
        <p
          className="line-clamp-2 whitespace-pre-line text-sm text-muted-foreground"
          title={schedule.prompt}
        >
          {schedule.prompt}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Chip
          icon={
            schedule.when.kind === "once" ? (
              <CalendarClockIcon />
            ) : (
              <RepeatIcon />
            )
          }
          text={whenText(schedule.when)}
          tip={
            schedule.when.kind === "once" ? exact(schedule.when.at) : undefined
          }
        />
        <Chip
          icon={
            schedule.where.kind === "fresh" ? (
              <MessageSquarePlusIcon />
            ) : (
              <MessageSquareTextIcon />
            )
          }
          text={place}
          tip={
            schedule.where.kind === "fresh"
              ? "A new conversation each run"
              : "This conversation"
          }
        />
        <Chip
          icon={<ClockIcon />}
          text={nextText(schedule, now)}
          tip={
            on && schedule.nextAt !== undefined
              ? `Next run ${exact(schedule.nextAt)}`
              : undefined
          }
        />
        {missed === undefined ? null : (
          <Chip
            icon={
              schedule.missed === "run" ? <HistoryIcon /> : <SkipForwardIcon />
            }
            text={missed}
            tip="If Core was off when it was due"
          />
        )}
        {schedule.lastRunAt === undefined || failed ? null : (
          <Chip
            icon={<CheckIcon />}
            text={`Ran ${friendlyTime(schedule.lastRunAt, now)}`}
            tip={`${exact(schedule.lastRunAt)}${schedule.lastStatus === "queued" ? ", queued behind a run" : ""}`}
          />
        )}
        {failed ? (
          <Chip
            danger
            icon={<AlertTriangleIcon />}
            text="Last run failed"
            tip={schedule.lastError}
          />
        ) : null}
      </div>
      <div className="mt-auto flex justify-end gap-0.5">
        {confirming ? (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Confirm delete"
              title="Confirm delete"
              className="text-destructive hover:text-destructive"
              onClick={onDelete}
            >
              <CheckIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Keep"
              title="Keep"
              onClick={() => setConfirming(false)}
            >
              <XIcon />
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Edit"
              title="Edit"
              onClick={onEdit}
            >
              <PencilIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Delete"
              title="Delete"
              onClick={() => setConfirming(true)}
            >
              <TrashIcon />
            </Button>
          </>
        )}
      </div>
    </article>
  );
}

/** A small icon and a value, muted but readable; the exact detail is in its tooltip. */
function Chip({
  icon,
  text,
  tip,
  danger = false,
}: {
  icon: ReactNode;
  text: string;
  tip?: string | undefined;
  danger?: boolean;
}) {
  return (
    <span
      title={tip ?? text}
      className={cn(
        "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md bg-background/60 px-2 py-1 text-xs [&>svg]:size-3.5 [&>svg]:shrink-0",
        danger ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {icon}
      <span className="truncate">{text}</span>
    </span>
  );
}
