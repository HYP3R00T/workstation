// The activity page's tabs, in the side column.

import type { Workspace } from "@workstation/protocol";
import { ActivityIcon, CircleXIcon, ScrollTextIcon } from "lucide-react";
import type { ReactNode } from "react";
import { setTab, type Tab, TITLES, tabStore } from "./activity-tabs.ts";

export function ActivityList({
  workspace,
  onChoose,
}: {
  workspace: Workspace | undefined;
  onChoose: () => void;
}) {
  const tab = tabStore.use();
  const reports = workspace?.reports?.length ?? 0;
  const item = (value: Tab, icon: ReactNode, count?: number) => (
    <li>
      <button
        type="button"
        aria-current={tab === value ? "page" : undefined}
        onClick={() => {
          setTab(value);
          onChoose();
        }}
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
        {item("failed", <CircleXIcon />, reports)}
        {item("record", <ScrollTextIcon />)}
      </ul>
    </div>
  );
}
