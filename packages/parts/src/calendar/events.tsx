// What a calendar shows, read once for all its views, and how one is drawn.
import { cn } from "@workstation/ui";
import type { KeyboardEvent, PointerEvent } from "react";
import { type Tint, tintColor, tintFill } from "../tint.ts";
import {
  addDays,
  dateOf,
  dayIn,
  daysBetween,
  isDay,
  minutesBetween,
  minutesOf,
  momentAt,
  read,
} from "./days.ts";

export type CalendarEvent = {
  id: string | number;
  title: string;
  /** A whole day, "2026-12-23", or a moment, "2026-12-23T09:30". */
  start: string;
  /** The last day it takes, or the moment it ends; the same day, or an hour later, if absent. */
  end?: string | undefined;
  color?: Tint | undefined;
};

export type Span = { start: string; end: string };

/** An event with its times read. */
export type Shown<Event> = Span & { event: Event; days: boolean };

export function shown<Event extends CalendarEvent>(event: Event): Shown<Event> {
  const start = read(event.start);
  const days = isDay(start);
  let end =
    event.end === undefined
      ? days
        ? start
        : momentAt(dayIn(start), minutesOf(start) + 60)
      : read(event.end);
  if (days) end = dayIn(end);
  else if (isDay(end)) end = `${end}T00:00`;
  if (end < start) end = start;
  return { event, start, end, days };
}

/** Sorted as people read a day: what takes whole days first, then by the clock. */
export const byStart = (a: Shown<unknown>, b: Shown<unknown>): number =>
  dayIn(a.start).localeCompare(dayIn(b.start)) ||
  Number(b.days) - Number(a.days) ||
  a.start.localeCompare(b.start) ||
  b.end.localeCompare(a.end);

/** Its last day; one that ends at midnight ends the day before. */
export const lastDay = ({ start, end, days }: Shown<unknown>): string =>
  !days && end > start && minutesOf(end) === 0 ? addDays(end, -1) : dayIn(end);

/** The same length, from another start. */
export function movedTo(item: Shown<unknown>, start: string): Span {
  return item.days
    ? { start, end: addDays(start, daysBetween(item.start, item.end)) }
    : {
        start,
        end: momentAt(
          dayIn(start),
          minutesOf(start) + minutesBetween(item.start, item.end),
        ),
      };
}

/** Moved by days and minutes; one of whole days only by days. */
export const movedBy = (
  item: Shown<unknown>,
  days: number,
  minutes = 0,
): Span =>
  movedTo(
    item,
    item.days
      ? addDays(item.start, days)
      : momentAt(addDays(item.start, days), minutesOf(item.start) + minutes),
  );

const time = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const date = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
});

export function clock(moment: string): string {
  const at = dateOf(moment);
  at.setHours(0, minutesOf(moment));
  return time.format(at);
}

/** When it is, in words: "9:30 – 10:15", or its days. */
export function when(item: Shown<unknown>): string {
  const one = dayIn(item.start) === lastDay(item);
  const day = (at: string) => date.format(dateOf(at));
  if (item.days)
    return one ? day(item.start) : `${day(item.start)} – ${day(item.end)}`;
  return one
    ? `${clock(item.start)} – ${clock(item.end)}`
    : `${day(item.start)} ${clock(item.start)} – ${day(item.end)} ${clock(item.end)}`;
}

export type EventActions<Event> = {
  /** Absent when events cannot be moved. */
  onMove?: ((event: Event, to: Span) => void) | undefined;
  onOpen?: ((event: Event) => void) | undefined;
};

/** One event as a coloured strip. Shift and the arrows move it: by days, and up and down by a quarter of an hour. */
export function EventChip<Event extends CalendarEvent>({
  item,
  line = false,
  onMove,
  onOpen,
  onDrag,
  keepFocus,
  moving = false,
  week = false,
  className,
  children,
}: EventActions<Event> & {
  item: Shown<Event>;
  /** On one line, its time before its title. */
  line?: boolean;
  onDrag?: ((event: PointerEvent, item: Shown<Event>) => void) | undefined;
  keepFocus?: ((id: string | number) => void) | undefined;
  moving?: boolean;
  /** Up and down move it by time, not by weeks. */
  week?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  const { event, days } = item;
  const press = (key: KeyboardEvent) => {
    if (onMove === undefined || !key.shiftKey) return;
    const by = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: week && !days ? [0, -15] : [-7, 0],
      ArrowDown: week && !days ? [0, 15] : [7, 0],
    }[key.key];
    if (by === undefined) return;
    key.preventDefault();
    keepFocus?.(event.id);
    onMove(event, movedBy(item, by[0] ?? 0, by[1]));
  };
  return (
    <button
      type="button"
      data-event={event.id}
      title={`${event.title}\n${when(item)}`}
      onClick={() => onOpen?.(event)}
      onKeyDown={press}
      onPointerDown={(down) => {
        // Not also a drag over the day behind it.
        down.stopPropagation();
        if (onMove !== undefined) onDrag?.(down, item);
      }}
      style={{
        background: tintFill(event.color),
        borderColor: tintColor(event.color),
      }}
      className={cn(
        "relative flex w-full min-w-0 overflow-hidden rounded-md border-l-3 px-1.5 text-left text-xs text-foreground outline-none select-none hover:brightness-95 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring dark:hover:brightness-125",
        line ? "h-5.5 items-center gap-1.5" : "flex-col py-0.5",
        moving && "z-20 opacity-80 shadow-md ring-2 ring-ring",
        className,
      )}
    >
      {line && !days ? (
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {clock(item.start)}
        </span>
      ) : null}
      <span className="max-w-full truncate font-medium">{event.title}</span>
      {line ? null : (
        <span className="max-w-full truncate text-muted-foreground tabular-nums">
          {when(item)}
        </span>
      )}
      {children}
    </button>
  );
}
