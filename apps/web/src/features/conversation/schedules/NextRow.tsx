// One schedule in a Coming up list: its name and its next run. It opens on the Schedules page.
import type { Schedule } from "@workstation/protocol";
import { useShell } from "@/state/window/shell.ts";
import { chosenSchedule } from "./chosen-schedule.ts";
import { nextText } from "./form.ts";

export function NextRow({
  schedule,
  now,
}: {
  schedule: Schedule;
  now: number;
}) {
  const shell = useShell();
  return (
    <li>
      <button
        type="button"
        onClick={() => {
          chosenSchedule.set(schedule.id);
          shell.selectActivity("schedules");
        }}
        className="flex w-full items-baseline gap-2 rounded-md px-1 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1 truncate">
          {schedule.title ?? schedule.prompt}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {nextText(schedule, now)}
        </span>
      </button>
    </li>
  );
}
