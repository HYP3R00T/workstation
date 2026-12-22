// The activity page's tabs and today's figures, in the side column.

import type { Workspace } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { ActivityIcon, CircleXIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import { gigabytes, useMachine } from "@/features/machines/use-machine.ts";
import { setTab, type Tab, TITLES, tabStore } from "./activity-tabs.ts";

/** The side column: the pages, then this computer's load. */
export function ActivityList({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const tab = tabStore.use();
  const machine = useMachine();
  const reports = workspace?.reports?.length ?? 0;
  const item = (value: Tab, icon: ReactNode, count?: number) => (
    <li>
      <button
        type="button"
        aria-current={tab === value ? "page" : undefined}
        onClick={() => setTab(value)}
        className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-sm outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent [&_svg]:size-4 [&_svg]:text-muted-foreground"
      >
        {icon}
        <span className="flex-1">{TITLES[value]}</span>
        {count === undefined || count === 0 ? null : (
          <span className="rounded-md bg-destructive/15 px-1.5 text-xs text-destructive tabular-nums">
            {count}
          </span>
        )}
      </button>
    </li>
  );
  return (
    <div className="flex h-full min-h-0 flex-col gap-4 px-2 pt-2">
      <div className="flex h-8 items-center gap-2 px-1.5">
        <ActivityIcon className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Activity</h2>
      </div>
      <ul className="flex flex-col gap-px">
        {item("all", <ActivityIcon />)}
        {item("failed", <CircleXIcon />)}
        {item("errors", <TriangleAlertIcon />, reports)}
      </ul>
      <section aria-label="This computer" className="flex flex-col gap-3 px-2">
        <h3 className="text-xs text-muted-foreground">
          {machine?.hostname ?? "This computer"}
        </h3>
        <Meter
          label="CPU"
          value={machine === undefined ? undefined : machine.cpu / 100}
          text={machine === undefined ? "…" : `${machine.cpu}%`}
        />
        <Meter
          label="Memory"
          value={
            machine === undefined
              ? undefined
              : machine.memoryUsed / machine.memoryTotal
          }
          text={
            machine === undefined
              ? "…"
              : `${gigabytes(machine.memoryUsed)} of ${gigabytes(machine.memoryTotal)}`
          }
        />
        {machine?.diskTotal === undefined ||
        machine.diskUsed === undefined ? null : (
          <Meter
            label="Disk"
            value={machine.diskUsed / machine.diskTotal}
            text={`${Math.round((machine.diskUsed / machine.diskTotal) * 100)}%`}
          />
        )}
      </section>
    </div>
  );
}

function Meter({
  label: name,
  value,
  text,
}: {
  label: string;
  value: number | undefined;
  text: string;
}) {
  return (
    <div className="flex flex-col gap-1 text-xs">
      <div className="flex items-baseline justify-between">
        <span>{name}</span>
        <span className="text-muted-foreground tabular-nums">{text}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full bg-foreground/60 transition-[width]",
            (value ?? 0) >= 0.85 && "bg-warning",
          )}
          style={{ width: `${Math.round((value ?? 0) * 100)}%` }}
        />
      </div>
    </div>
  );
}
