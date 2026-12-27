// The rail: the app's spine, icons only, 52px. Home, Projects, Studios, Artifacts, Inbox, Activity, Usage and Schedules, with
// Preferences at the bottom. The Inbox carries the count of what needs you; the area on screen is marked. It keeps its
// own solid surface everywhere, Home's scene included, so its icons read the same on every page and in every theme.
import { cn, Hint } from "@workstation/ui";
import {
  ActivityIcon,
  ChartColumnIcon,
  ClockIcon,
  FolderIcon,
  HomeIcon,
  InboxIcon,
  LayoutGridIcon,
  SettingsIcon,
  ShapesIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { readPreferences } from "@/features/preferences/ahead.ts";
import { closeStudio } from "@/features/studios/runtime.ts";
import { prepareFrame } from "@/features/studios/spare.ts";
import { ahead } from "@/lib/ahead.ts";
import { readAhead } from "@/lib/kept.ts";
import { type Activity, useShell } from "@/state/shell.ts";

/** What an area asks Core for when it opens. */
function readArea(activity: Activity): void {
  if (activity === "preferences") readPreferences("providers");
  if (activity === "activity") readAhead(["/api/activity?count=500"]);
  if (activity === "usage") readAhead(["/api/usage/breakdown"]);
  if (activity === "schedules") readAhead(["/api/schedules"]);
  if (activity === "studios") prepareFrame();
}

export function Rail({
  needsYou,
}: {
  /** What needs the owner: the Inbox's first tab. */
  needsYou: number;
}) {
  const shell = useShell();
  const keys: Partial<Record<Activity, string | undefined>> = {
    home: useShortcut("view.showHome"),
    conversations: useShortcut("view.showConversations"),
    studios: useShortcut("view.showStudios"),
    inbox: useShortcut("view.showInbox"),
    schedules: useShortcut("view.showSchedules"),
    activity: useShortcut("view.showActivity"),
    preferences: useShortcut("preferences.open"),
  };
  const item = (
    activity: Activity,
    label: string,
    icon: ReactNode,
    badge?: number | "dot",
  ) => (
    <RailButton
      key={activity}
      label={label}
      shortcut={keys[activity]}
      active={shell.activity === activity}
      badge={badge}
      load={() => readArea(activity)}
      onClick={() => {
        // From a studio, back to all of them.
        if (activity === "studios" && shell.activity === activity)
          closeStudio();
        shell.toggleActivity(activity);
      }}
    >
      {icon}
    </RailButton>
  );
  return (
    <nav
      id="sidebar-primary"
      aria-label="Areas"
      className="relative z-10 flex w-[52px] shrink-0 flex-col items-center gap-1 border-border/70 border-r bg-sidebar py-2 max-sm:h-13 max-sm:w-full max-sm:flex-row max-sm:justify-around max-sm:border-t max-sm:border-r-0 max-sm:px-1 max-sm:py-0"
    >
      {item("home", "Home", <HomeIcon />)}
      {item("conversations", "Projects", <FolderIcon />)}
      {item("studios", "Studios", <LayoutGridIcon />)}
      {item("artifacts", "Artifacts", <ShapesIcon />)}
      {item(
        "inbox",
        "Inbox",
        <InboxIcon />,
        needsYou > 0 ? needsYou : undefined,
      )}
      {item("activity", "Activity", <ActivityIcon />)}
      {item("usage", "Usage", <ChartColumnIcon />)}
      {item("schedules", "Schedules", <ClockIcon />)}
      <div className="flex-1 max-sm:hidden" />
      {item("preferences", "Preferences", <SettingsIcon />)}
    </nav>
  );
}

function RailButton({
  label,
  shortcut,
  active = false,
  badge,
  load,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string | undefined;
  active?: boolean;
  /** A count, or a dot: something here needs you. */
  badge?: number | "dot" | undefined;
  /** Reads what the area shows, while the pointer rests here. */
  load: () => void;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Hint
      label={label}
      side="right"
      shortcut={shortcut}
      render={
        <button
          type="button"
          aria-label={
            badge === undefined
              ? label
              : badge === "dot"
                ? `${label}, needs you`
                : `${label}, ${badge} new`
          }
          aria-pressed={active}
          onClick={onClick}
          {...ahead(load)}
          className={cn(
            "relative grid size-9 place-items-center rounded-lg text-muted-foreground outline-none transition-colors duration-(--motion-duration) hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-[18px]",
            active && "bg-foreground/10 text-foreground",
          )}
        />
      }
    >
      {children}
      {badge === undefined ? null : badge === "dot" ? (
        <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-warning ring-2 ring-sidebar" />
      ) : (
        <span className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-warning px-1 text-[10px] font-semibold text-background tabular-nums">
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </Hint>
  );
}
