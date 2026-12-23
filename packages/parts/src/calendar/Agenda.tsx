// The agenda: a month's events as a list, day by day.
import { cn, Empty, EmptyHeader, EmptyTitle } from "@workstation/ui";
import { tintColor } from "../tint.ts";
import { addDays, addMonths, dateOf, dayIn } from "./days.ts";
import { byStart, type CalendarEvent, lastDay, when } from "./events.tsx";
import type { ViewProps } from "./Month.tsx";

export function Agenda<Event extends CalendarEvent>({
  day,
  today,
  items,
  onOpen,
}: ViewProps<Event>) {
  const from = `${day.slice(0, 7)}-01`;
  const to = addDays(addMonths(day, 1), -1);
  const days = new Map<string, typeof items>();
  for (const item of [...items].sort(byStart)) {
    if (lastDay(item) < from || dayIn(item.start) > to) continue;
    const at = dayIn(item.start) < from ? from : dayIn(item.start);
    days.set(at, [...(days.get(at) ?? []), item]);
  }
  if (days.size === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Nothing this month</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto">
      {[...days].map(([at, list]) => (
        <section key={at} className="flex gap-4">
          <h3
            aria-current={at === today ? "date" : undefined}
            className={cn(
              "w-28 shrink-0 pt-2 text-sm text-muted-foreground",
              at === today && "font-medium text-primary",
            )}
          >
            {dateOf(at).toLocaleDateString(undefined, {
              weekday: "short",
              day: "numeric",
              month: "short",
            })}
          </h3>
          <ul className="flex min-w-0 flex-1 flex-col">
            {list.map((item) => (
              <li key={item.event.id}>
                <button
                  type="button"
                  onClick={() => onOpen?.(item.event)}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: tintColor(item.event.color) }}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {item.event.title}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {item.days && lastDay(item) === dayIn(item.start)
                      ? "All day"
                      : when(item)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
