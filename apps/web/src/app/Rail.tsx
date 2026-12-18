// The rail: the app's spine, icons only, 52px. Home, Athena, Projects, Studios, Inbox, Activity and Schedules, with
// Preferences and you at the bottom. The Inbox carries the count of what needs you; the area on screen is marked. Over Home's
// scene the rail turns clear, so Home belongs to the picture.
import {
  cn,
  Kbd,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workstation/ui";
import {
  ActivityIcon,
  ClockIcon,
  FolderIcon,
  HomeIcon,
  InboxIcon,
  LayoutGridIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import type { CoordinatorControl } from "@/features/coordinator/control.ts";
import { useHome } from "@/features/home/home.ts";
import { type Activity, useShell } from "./shell.tsx";

export function Rail({
  coordinator,
  needsYou,
}: {
  coordinator: CoordinatorControl;
  /** What needs the owner: the Inbox's first tab. */
  needsYou: number;
}) {
  const shell = useShell();
  const athenaOpen = coordinator.isOpen(shell);
  const keys: Partial<Record<Activity | "athena", string | undefined>> = {
    home: useShortcut("view.showHome"),
    athena: useShortcut("coordinator.toggle"),
    conversations: useShortcut("view.showConversations"),
    studios: useShortcut("view.showStudios"),
    inbox: useShortcut("view.showInbox"),
    schedules: useShortcut("view.showSchedules"),
    activity: useShortcut("view.showActivity"),
    preferences: useShortcut("preferences.open"),
  };
  const home = useHome();
  const clear = shell.activity === "home" && shell.preferencesTab === undefined;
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
      active={shell.activity === activity && !athenaOpen}
      badge={badge}
      onClick={() => {
        // Athena shows under Projects' place: Projects leaves her for the project's threads rather than hiding the list.
        if (athenaOpen && activity === "conversations") {
          coordinator.leave(shell);
          return;
        }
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
      className={cn(
        "relative z-10 flex w-[52px] shrink-0 flex-col items-center gap-1 py-2 transition-colors duration-(--motion-duration)",
        // Only dark themes let the picture run under the rail: a light rail's dark icons would sink into a night sky.
        clear ? "bg-sidebar dark:bg-transparent" : "bg-sidebar",
      )}
    >
      {item("home", "Home", <HomeIcon />)}
      {coordinator.profile === undefined ? null : (
        <RailButton
          label={coordinator.profile.name}
          shortcut={keys.athena}
          active={athenaOpen}
          onClick={() => coordinator.toggle(shell)}
        >
          <Avatar
            avatar={coordinator.profile.avatar}
            color={coordinator.profile.color}
            className="size-5"
          />
        </RailButton>
      )}
      {item("conversations", "Projects", <FolderIcon />)}
      {item("studios", "Studios", <LayoutGridIcon />)}
      {item(
        "inbox",
        "Inbox",
        <InboxIcon />,
        needsYou > 0 ? needsYou : undefined,
      )}
      {item("activity", "Activity", <ActivityIcon />)}
      {item("schedules", "Schedules", <ClockIcon />)}
      <div className="flex-1" />
      {item("preferences", "Preferences", <SettingsIcon />)}
      <RailButton
        label={home.name === "" ? "You" : home.name}
        onClick={() => shell.openPreferences("account")}
      >
        <span className="grid size-6 place-items-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
          {(home.name.trim()[0] ?? "Y").toUpperCase()}
        </span>
      </RailButton>
    </nav>
  );
}

function RailButton({
  label,
  shortcut,
  active = false,
  badge,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string | undefined;
  active?: boolean;
  /** A count, or a dot: something here needs you. */
  badge?: number | "dot" | undefined;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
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
      </TooltipTrigger>
      <TooltipContent side="right" className="flex items-center gap-2">
        <span>{label}</span>
        {shortcut === undefined ? null : <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
