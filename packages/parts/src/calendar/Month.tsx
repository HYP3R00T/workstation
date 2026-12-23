// A month: a row for each week, where an event is a strip over the days it takes. What does not fit is behind "+2".
import {
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import { useEffect, useRef, useState } from "react";
import { startDrag } from "../drag.ts";
import { useKeptFocus } from "../focus.ts";
import {
  addDays,
  dateOf,
  dayIn,
  daysBetween,
  inRows,
  weeksOf,
} from "./days.ts";
import {
  byStart,
  type CalendarEvent,
  EventChip,
  lastDay,
  movedBy,
  type Shown,
  type Span,
} from "./events.tsx";

const ROW = 24;
const HEAD = 30;
const long = new Intl.DateTimeFormat(undefined, { dateStyle: "full" });

export type ViewProps<Event extends CalendarEvent> = {
  day: string;
  today: string;
  first: number;
  items: readonly Shown<Event>[];
  onOpen: ((event: Event) => void) | undefined;
  onMove: ((event: Event, to: Span) => void) | undefined;
  onCreate: ((at: Span) => void) | undefined;
  /** To the week of a day. */
  onDay(day: string): void;
};

/** The events of the days from `from` on, each with its first and last place among them. */
export function across<Event>(
  items: readonly Shown<Event>[],
  from: string,
  days: number,
) {
  const to = addDays(from, days - 1);
  const here = items
    .filter((item) => dayIn(item.start) <= to && lastDay(item) >= from)
    .map((item) => ({
      item,
      from: Math.max(0, daysBetween(from, item.start)),
      to: Math.min(days - 1, daysBetween(from, lastDay(item))),
    }))
    .sort((a, b) => a.from - b.from || b.to - a.to || byStart(a.item, b.item));
  return inRows(here, (item) => item).map(({ item, row }) => ({
    ...item,
    row,
  }));
}

/** The day under the pointer, by the cells that say theirs. */
export function dayUnder(
  root: HTMLElement | null,
  x: number,
  y: number,
): string | undefined {
  for (const cell of root?.querySelectorAll<HTMLElement>("[data-day]") ?? []) {
    const box = cell.getBoundingClientRect();
    if (x >= box.left && x < box.right && y >= box.top && y < box.bottom)
      return cell.dataset.day;
  }
  return undefined;
}

export function Month<Event extends CalendarEvent>({
  day,
  today,
  first,
  items,
  onOpen,
  onMove,
  onCreate,
  onDay,
}: ViewProps<Event>) {
  const root = useRef<HTMLDivElement>(null);
  const weeks = weeksOf(day, first);
  const [tall, setTall] = useState(120);
  const [drag, setDrag] = useState<{ id: Event["id"]; to: Span }>();
  const keepFocus = useKeptFocus(root, "data-event");
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const watch = new ResizeObserver(() => {
      const week = element.querySelector("[data-week]");
      if (week !== null) setTall(week.clientHeight);
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  const room = Math.max(1, Math.floor((tall - HEAD) / ROW));
  const drawn = items.map((item) =>
    item.event.id === drag?.id ? { ...item, ...drag.to } : item,
  );

  const grab = (event: React.PointerEvent, item: Shown<Event>) => {
    const from = dayUnder(root.current, event.clientX, event.clientY);
    if (from === undefined) return;
    let to: Span = item;
    startDrag(event, {
      begin: () => setDrag({ id: item.event.id, to }),
      move: ({ x, y }) => {
        const at = dayUnder(root.current, x, y);
        if (at === undefined) return;
        to = movedBy(item, daysBetween(from, at));
        setDrag({ id: item.event.id, to });
      },
      end: (kept) => {
        setDrag(undefined);
        if (kept && to.start !== item.start)
          onMove?.(item.event, { start: to.start, end: to.end });
      },
    });
  };

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col">
      <div className="grid shrink-0 grid-cols-7 text-xs text-muted-foreground">
        {Array.from({ length: 7 }, (_, at) => addDays(weeks[0] ?? day, at)).map(
          (at) => (
            <span key={at} className="px-2 pb-1">
              {dateOf(at).toLocaleDateString(undefined, { weekday: "short" })}
            </span>
          ),
        )}
      </div>
      {weeks.map((week) => {
        const placed = across(drawn, week, 7);
        return (
          <div
            key={week}
            data-week
            className="relative grid min-h-24 flex-1 grid-cols-7 border-t border-border/60"
          >
            {Array.from({ length: 7 }, (_, at) => addDays(week, at)).map(
              (at, place) => {
                const here = placed.filter(
                  (item) => item.from <= place && item.to >= place,
                );
                // The last line says how many more there are.
                const over = here.filter(({ row }) => row >= room - 1).length;
                const more =
                  here.some(({ row }) => row >= room) && over > 0 ? over : 0;
                return (
                  // biome-ignore lint/a11y/noStaticElementInteractions: the calendar's button adds one with the keyboard
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the calendar's button adds one with the keyboard
                  <div
                    key={at}
                    data-day={at}
                    className={cn(
                      "min-w-0 not-first:border-l not-first:border-border/60",
                      onCreate !== undefined && "cursor-cell",
                    )}
                    onClick={(event) => {
                      if (event.target === event.currentTarget)
                        onCreate?.({ start: at, end: at });
                    }}
                  >
                    <button
                      type="button"
                      aria-label={long.format(dateOf(at))}
                      aria-current={at === today ? "date" : undefined}
                      onClick={() => onDay(at)}
                      className={cn(
                        "m-1 flex size-6 items-center justify-center rounded-full text-xs tabular-nums outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                        at.slice(0, 7) !== day.slice(0, 7) &&
                          "text-muted-foreground/70",
                        at === today &&
                          "bg-primary font-medium text-primary-foreground hover:bg-primary",
                      )}
                    >
                      {Number(at.slice(8))}
                    </button>
                    {more === 0 ? null : (
                      <Popover>
                        <PopoverTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="xs"
                              className="absolute z-10 h-5.5 px-1.5 text-muted-foreground"
                              style={{
                                top: HEAD + (room - 1) * ROW,
                                left: `calc(${(place / 7) * 100}% + 3px)`,
                              }}
                            />
                          }
                        >
                          +{more}
                        </PopoverTrigger>
                        <PopoverContent className="gap-1">
                          <span className="pb-1 text-muted-foreground">
                            {long.format(dateOf(at))}
                          </span>
                          {here.map(({ item }) => (
                            <EventChip
                              key={item.event.id}
                              item={item}
                              line
                              onOpen={onOpen}
                            />
                          ))}
                        </PopoverContent>
                      </Popover>
                    )}
                  </div>
                );
              },
            )}
            {placed.map(({ item, from, to, row }) => {
              // Hidden where any of its days has no line left for it.
              const crowded = placed.some(
                (other) =>
                  other.row >= room && other.from <= to && other.to >= from,
              );
              if (row >= (crowded ? room - 1 : room)) return null;
              return (
                <div
                  key={item.event.id}
                  className="absolute px-[3px]"
                  style={{
                    top: HEAD + row * ROW,
                    left: `${(from / 7) * 100}%`,
                    width: `${((to - from + 1) / 7) * 100}%`,
                  }}
                >
                  <EventChip
                    item={item}
                    line
                    moving={drag?.id === item.event.id}
                    onOpen={onOpen}
                    onMove={onMove}
                    onDrag={grab}
                    keepFocus={keepFocus}
                  />
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
