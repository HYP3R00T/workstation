// A week by the hour: what takes whole days on top, the rest where it lies, moved and made longer in steps of a quarter
// of an hour. Dragging over an empty stretch makes a new one.
import { cn } from "@workstation/ui";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { startDrag } from "../drag.ts";
import { useKeptFocus } from "../focus.ts";
import {
  addDays,
  dateOf,
  dayIn,
  daysBetween,
  minutesBetween,
  minutesOf,
  momentAt,
  momentOf,
  sideBySide,
  weekStart,
} from "./days.ts";
import {
  byStart,
  type CalendarEvent,
  clock,
  EventChip,
  movedBy,
  type Shown,
  type Span,
} from "./events.tsx";
import { across, dayUnder, type ViewProps } from "./Month.tsx";

const HOUR = 48;
const STEP = 15;
const LINE = 24;
/** The hour a week opens at. */
const MORNING = 7;
const DAYS = [0, 1, 2, 3, 4, 5, 6];
const HOURS = Array.from({ length: 23 }, (_, at) => at + 1);

const hours = new Intl.DateTimeFormat(undefined, { hour: "numeric" });

const stepped = (px: number) => Math.round((px / HOUR) * (60 / STEP)) * STEP;

/** Longer than a day goes to the top, as calendars do. */
const onTop = (item: Shown<unknown>) =>
  item.days || minutesBetween(item.start, item.end) >= 1440;

export function Week<Event extends CalendarEvent>({
  day,
  today,
  first,
  items,
  onOpen,
  onMove,
  onCreate,
}: ViewProps<Event>) {
  const root = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const from = weekStart(day, first);
  const [drag, setDrag] = useState<{ id: Event["id"]; to: Span }>();
  const [fresh, setFresh] = useState<Span>();
  const [now, setNow] = useState(() => momentOf(new Date()));
  const keepFocus = useKeptFocus(root, "data-event");
  useEffect(() => {
    root.current?.scrollTo({ top: MORNING * HOUR });
    const tick = setInterval(() => setNow(momentOf(new Date())), 30_000);
    return () => clearInterval(tick);
  }, []);
  const drawn = items.map((item) =>
    item.event.id === drag?.id ? { ...item, ...drag.to } : item,
  );
  const top = across(drawn.filter(onTop), from, 7);
  const rows = Math.max(0, ...top.map(({ row }) => row + 1));

  /** Follows a drag, with the span that `at` makes of it. */
  const grab = (
    event: PointerEvent,
    item: Shown<Event>,
    at: (days: number, minutes: number) => Span,
  ) => {
    const began = dayUnder(root.current, event.clientX, event.clientY);
    const scrolled = root.current?.scrollTop ?? 0;
    if (began === undefined) return;
    let to: Span = item;
    startDrag(event, {
      begin: () => setDrag({ id: item.event.id, to }),
      move: ({ x, dy }) => {
        const over = dayUnder(root.current, x, event.clientY) ?? began;
        const down = dy + (root.current?.scrollTop ?? 0) - scrolled;
        to = at(daysBetween(began, over), stepped(down));
        setDrag({ id: item.event.id, to });
      },
      end: (kept) => {
        setDrag(undefined);
        if (kept && (to.start !== item.start || to.end !== item.end))
          onMove?.(item.event, { start: to.start, end: to.end });
      },
    });
  };
  const move = (event: PointerEvent, item: Shown<Event>) =>
    grab(event, item, (days, minutes) =>
      movedBy(item, days, onTop(item) ? 0 : minutes),
    );
  const stretch = (event: PointerEvent, item: Shown<Event>) => {
    event.stopPropagation();
    grab(event, item, (_, minutes) => ({
      start: item.start,
      end: momentAt(
        dayIn(item.start),
        minutesOf(item.start) +
          Math.max(STEP, minutesBetween(item.start, item.end) + minutes),
      ),
    }));
  };

  /** A new one, from where the pointer went down; a click takes an hour. */
  const make = (event: PointerEvent<HTMLElement>, at: string) => {
    if (onCreate === undefined || event.button !== 0) return;
    const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
    const begin = Math.floor(((y / HOUR) * 60) / STEP) * STEP;
    let to: Span | undefined;
    startDrag(event, {
      move: ({ dy }) => {
        const end = begin + stepped(dy);
        const [low, high] = end < begin ? [end, begin] : [begin, end];
        to = {
          start: momentAt(at, Math.max(0, low)),
          end: momentAt(at, Math.min(1440, Math.max(high, low + STEP))),
        };
        setFresh(to);
      },
      end: (kept) => {
        setFresh(undefined);
        if (kept && to !== undefined) onCreate(to);
      },
    });
  };
  const click = (event: React.MouseEvent<HTMLElement>, at: string) => {
    if (event.target !== event.currentTarget) return;
    const y = event.clientY - event.currentTarget.getBoundingClientRect().top;
    const hour = Math.floor(((y / HOUR) * 60) / 30) * 30;
    onCreate?.({ start: momentAt(at, hour), end: momentAt(at, hour + 60) });
  };

  const column = (at: number) => ({
    left: `${(at / 7) * 100}%`,
    width: `${100 / 7}%`,
  });
  return (
    <div ref={root} className="h-full min-h-0 overflow-auto">
      <div className="min-w-160">
        <div className="sticky top-0 z-30 bg-background pb-1 pl-14">
          <div className="grid grid-cols-7">
            {DAYS.map((at) => addDays(from, at)).map((at) => (
              <span
                key={at}
                aria-current={at === today ? "date" : undefined}
                className="flex items-center gap-1.5 px-2 py-1 text-xs text-muted-foreground"
              >
                {dateOf(at).toLocaleDateString(undefined, { weekday: "short" })}
                <span
                  className={cn(
                    "flex size-6 items-center justify-center rounded-full text-sm text-foreground tabular-nums",
                    at === today && "bg-primary text-primary-foreground",
                  )}
                >
                  {Number(at.slice(8))}
                </span>
              </span>
            ))}
          </div>
          {/* A click between adds one of a whole day. */}
          <div
            className="relative grid grid-cols-7"
            style={{ height: Math.max(1, rows + 0.4) * LINE }}
          >
            {DAYS.map((at) => addDays(from, at)).map((at) => (
              // biome-ignore lint/a11y/noStaticElementInteractions: the calendar's button adds one with the keyboard
              // biome-ignore lint/a11y/useKeyWithClickEvents: the calendar's button adds one with the keyboard
              <div
                key={at}
                data-day={at}
                onClick={() => onCreate?.({ start: at, end: at })}
              />
            ))}
            {top.map(({ item, from: a, to: b, row }) => (
              <div
                key={item.event.id}
                className="absolute px-[3px]"
                style={{
                  top: row * LINE,
                  left: `${(a / 7) * 100}%`,
                  width: `${((b - a + 1) / 7) * 100}%`,
                }}
              >
                <EventChip
                  item={item}
                  line
                  week
                  moving={drag?.id === item.event.id}
                  onOpen={onOpen}
                  onMove={onMove}
                  onDrag={move}
                  keepFocus={keepFocus}
                />
              </div>
            ))}
          </div>
        </div>
        <div
          ref={grid}
          className="relative ml-14 border-t border-border/60"
          style={{ height: 24 * HOUR }}
        >
          {HOURS.map((hour) => (
            <div
              key={hour}
              className="pointer-events-none absolute inset-x-0 border-t border-border/60"
              style={{ top: hour * HOUR }}
            >
              <span className="absolute -top-2 -left-14 w-12 text-right text-[11px] whitespace-nowrap text-muted-foreground tabular-nums">
                {hours.format(new Date(2026, 0, 1, hour))}
              </span>
            </div>
          ))}
          {DAYS.map((place) => {
            const at = addDays(from, place);
            const next = addDays(at, 1);
            const inDay = drawn
              .filter(
                (item) =>
                  !onTop(item) &&
                  item.start < `${next}T00:00` &&
                  (item.end > `${at}T00:00` || item.start >= `${at}T00:00`),
              )
              .sort(byStart);
            const span = ({ start, end }: Span) => {
              const begin = Math.max(0, minutesBetween(`${at}T00:00`, start));
              const until = Math.min(1440, minutesBetween(`${at}T00:00`, end));
              // A short one keeps a line's height.
              return { from: begin, to: Math.max(until, begin + 25) };
            };
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: the calendar's button adds one with the keyboard
              // biome-ignore lint/a11y/useKeyWithClickEvents: the calendar's button adds one with the keyboard
              <div
                key={at}
                data-day={at}
                style={column(place)}
                className={cn(
                  "absolute inset-y-0 not-first:border-l not-first:border-border/60",
                  onCreate !== undefined && "cursor-cell",
                )}
                onPointerDown={(event) => make(event, at)}
                onClick={(event) => click(event, at)}
              >
                {sideBySide(inDay, span).map(({ item, place: lane, among }) => {
                  const { from: begin, to: until } = span(item);
                  const height = ((until - begin) / 60) * HOUR - 2;
                  return (
                    <div
                      key={item.event.id}
                      className="absolute pr-[3px] pl-px"
                      style={{
                        top: (begin / 60) * HOUR + 1,
                        height,
                        left: `${(lane / among) * 100}%`,
                        width: `${100 / among}%`,
                      }}
                    >
                      <EventChip
                        item={item}
                        line={height < 36}
                        week
                        moving={drag?.id === item.event.id}
                        onOpen={onOpen}
                        onMove={onMove}
                        onDrag={move}
                        keepFocus={keepFocus}
                        className="h-full"
                      >
                        {onMove === undefined ? null : (
                          <span
                            aria-hidden
                            onPointerDown={(event) => stretch(event, item)}
                            className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize"
                          />
                        )}
                      </EventChip>
                    </div>
                  );
                })}
                {fresh === undefined || dayIn(fresh.start) !== at ? null : (
                  <div
                    className="pointer-events-none absolute inset-x-px rounded-md bg-primary/20 px-1.5 text-xs ring-1 ring-primary/50"
                    style={{
                      top: (span(fresh).from / 60) * HOUR,
                      height:
                        (minutesBetween(fresh.start, fresh.end) / 60) * HOUR,
                    }}
                  >
                    {clock(fresh.start)} – {clock(fresh.end)}
                  </div>
                )}
                {at !== dayIn(now) ? null : (
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 z-20 h-0.5 rounded-full bg-destructive"
                    style={{ top: (minutesOf(now) / 60) * HOUR }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
