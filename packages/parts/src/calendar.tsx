// A calendar by month, by week and as a list. Events are moved by dragging or with Shift and the arrow keys; it tells
// where one was moved to, or where a new one is wanted, and keeping that is up to the screen.
import { Button, cn, IconButton, Segmented } from "@workstation/ui";
import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Columns3Icon,
  ListIcon,
  PlusIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Agenda } from "./calendar/Agenda.tsx";
import {
  addDays,
  addMonths,
  dateOf,
  dayIn,
  dayOf,
  weekStart,
} from "./calendar/days.ts";
import { type CalendarEvent, type Span, shown } from "./calendar/events.tsx";
import { Month } from "./calendar/Month.tsx";
import { Week } from "./calendar/Week.tsx";

export type { CalendarEvent };
export type CalendarView = "month" | "week" | "agenda";
/** From and to, as an event's `start` and `end`. */
export type CalendarSpan = Span;

export type CalendarProps<Event extends CalendarEvent> = {
  events: readonly Event[];
  onOpen?(event: Event): void;
  /** Without it events stay where they are. */
  onMove?(event: Event, to: CalendarSpan): void;
  /** Without it no new one can be made. */
  onCreate?(at: CalendarSpan): void;
  /** What it starts with; the month, today. */
  view?: CalendarView;
  day?: string;
  /** The day a week starts on, 0 for Sunday; as the person's language has it if absent. */
  firstDay?: number;
  className?: string;
};

const VIEWS = [
  { value: "month", label: "Month", icon: <CalendarDaysIcon /> },
  { value: "week", label: "Week", icon: <Columns3Icon /> },
  { value: "agenda", label: "List", icon: <ListIcon /> },
] as const;

function firstOfWeek(): number {
  const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
    getWeekInfo?(): { firstDay: number };
  };
  return (locale.getWeekInfo?.().firstDay ?? 1) % 7;
}

export function Calendar<Event extends CalendarEvent>({
  events,
  onOpen,
  onMove,
  onCreate,
  view: startView = "month",
  day: startDay,
  firstDay,
  className,
}: CalendarProps<Event>) {
  const today = dayOf(new Date());
  const [view, setView] = useState<CalendarView>(startView);
  const [day, setDay] = useState(startDay ?? today);
  const first = firstDay ?? firstOfWeek();
  const items = useMemo(() => events.map((event) => shown(event)), [events]);
  const turn = (by: number) =>
    setDay(view === "week" ? addDays(day, by * 7) : addMonths(day, by));
  const start = weekStart(day, first);
  const title =
    view === "week"
      ? new Intl.DateTimeFormat(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
        }).formatRange(dateOf(start), dateOf(addDays(start, 6)))
      : dateOf(day).toLocaleDateString(undefined, {
          month: "long",
          year: "numeric",
        });
  const props = {
    day,
    today,
    first,
    items,
    onOpen,
    onMove,
    onCreate,
    onDay: (at: string) => {
      setDay(dayIn(at));
      setView("week");
    },
  };
  const View = { month: Month, week: Week, agenda: Agenda }[view];
  return (
    <div className={cn("flex h-full min-h-0 flex-col gap-3", className)}>
      <header className="flex flex-wrap items-center gap-1">
        <h2 aria-live="polite" className="mr-2 text-lg font-medium">
          {title}
        </h2>
        <IconButton label="Earlier" onClick={() => turn(-1)}>
          <ChevronLeftIcon />
        </IconButton>
        <Button size="sm" variant="ghost" onClick={() => setDay(today)}>
          Today
        </Button>
        <IconButton label="Later" onClick={() => turn(1)}>
          <ChevronRightIcon />
        </IconButton>
        <span className="flex-1" />
        <Segmented
          label="View"
          iconsOnly
          value={view}
          options={VIEWS}
          onChange={setView}
        />
        {onCreate === undefined ? null : (
          <IconButton
            label="New"
            onClick={() => {
              const near =
                view === "week"
                  ? today >= start && today <= addDays(start, 6)
                  : today.slice(0, 7) === day.slice(0, 7);
              const at = near ? today : day;
              onCreate({ start: at, end: at });
            }}
          >
            <PlusIcon />
          </IconButton>
        )}
      </header>
      <div className="min-h-0 flex-1">
        <View {...props} />
      </div>
    </div>
  );
}
