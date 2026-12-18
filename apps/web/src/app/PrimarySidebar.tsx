// The primary sidebar, the app's spine. At the top, the selected machine, which scopes everything below it; then
// that machine's sections, Conversations and Studios, like VS Code's activity bar; Preferences at the bottom.
// Choosing a section shows its list in the secondary sidebar; choosing the selected one again hides that list. The
// coordinator opens from its entry above Preferences. The sidebar toggles between icons with labels and a slim icon rail
// (Mod+B), and its edge resizes it; it never hides.
import {
  AvatarButton,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@workstation/ui";
import {
  BlocksIcon,
  ClockIcon,
  HomeIcon,
  InboxIcon,
  LayoutGridIcon,
  MessagesSquareIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import type { Status } from "@/features/chat/use-conversation.ts";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import type { CoordinatorControl } from "@/features/coordinator/control.ts";
import { MachineSwitcher } from "@/features/machines/MachineSwitcher.tsx";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { PrimaryResizeHandle } from "./PrimaryResizeHandle.tsx";
import { type Activity, useShell } from "./shell.tsx";

export function PrimarySidebar({
  status,
  coordinator,
  inboxUnread,
}: {
  status: Status;
  /** Unread inbox items, shown on its entry. */
  inboxUnread: number;
  /** Who the coordinator is and how to open it; its entry sits above Preferences. */
  coordinator: CoordinatorControl;
}) {
  const shell = useShell();
  const sidebar = useSidebar();
  /** The coordinator showing in the main area: it is the one place marked, not the list it was opened over. */
  const coordinatorOpen = coordinator.isOpen(shell);
  const coordinatorKey = useShortcut("coordinator.toggle");
  const keys: Partial<Record<Activity, string | undefined>> = {
    conversations: useShortcut("view.showConversations"),
    studios: useShortcut("view.showStudios"),
    inbox: useShortcut("view.showInbox"),
    schedules: useShortcut("view.showSchedules"),
    preferences: useShortcut("preferences.open"),
  };
  const item = (
    activity: Activity,
    label: string,
    icon: ReactNode,
    badge?: ReactNode,
  ) => {
    const selected = shell.activity === activity && !coordinatorOpen;
    const key = keys[activity];
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={key ? `${label} (${key})` : label}
          aria-label={label}
          isActive={selected}
          aria-pressed={selected}
          className="[&>svg]:size-[18px] data-active:[&_svg]:text-sidebar-accent-foreground"
          aria-controls="sidebar-secondary"
          onClick={() => {
            if (sidebar.isMobile) sidebar.setOpenMobile(false);
            shell.toggleActivity(activity);
          }}
        >
          {icon}
          <span>{label}</span>
        </SidebarMenuButton>
        {badge !== undefined ? (
          <SidebarMenuBadge>{badge}</SidebarMenuBadge>
        ) : null}
      </SidebarMenuItem>
    );
  };
  return (
    <Sidebar
      id="sidebar-primary"
      collapsible="icon"
      aria-label="Machine, its sections, and preferences"
      // A box like the main area's, flush with the window's left edge: no lines inside or beside it.
      className="pt-1.5 group-data-[side=left]:border-r-0 *:data-[slot=sidebar-inner]:rounded-r-xl *:data-[slot=sidebar-inner]:border *:data-[slot=sidebar-inner]:border-l-0 *:data-[slot=sidebar-inner]:bg-background *:data-[slot=sidebar-inner]:shadow-xs"
    >
      <SidebarHeader>
        <MachineSwitcher
          machine={LOCAL_MACHINE}
          status={status}
          onManage={() => {
            if (shell.activity !== "machines" || !shell.isOpen("secondary")) {
              shell.selectActivity("machines");
            }
          }}
          onShowBrowsers={() => shell.openPreferences("advanced")}
        />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu className="gap-1">
            {item("home", "Home", <HomeIcon />)}
            {item("conversations", "Conversations", <MessagesSquareIcon />)}
            {item(
              "inbox",
              "Inbox",
              <InboxIcon />,
              inboxUnread === 0 ? undefined : inboxUnread,
            )}
            {item("studios", "Studios", <LayoutGridIcon />)}
            {item("schedules", "Schedules", <ClockIcon />)}
            {item("gallery", "Components", <BlocksIcon />)}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu className="gap-1">
          {coordinator.profile === undefined ? null : (
            <SidebarMenuItem>
              <AvatarButton
                label={coordinator.profile.name}
                {...(coordinatorKey === undefined
                  ? {}
                  : { shortcut: coordinatorKey })}
                active={coordinatorOpen}
                compact={sidebar.state === "collapsed" && !sidebar.isMobile}
                onClick={() => {
                  if (sidebar.isMobile) sidebar.setOpenMobile(false);
                  coordinator.toggle(shell);
                }}
                avatar={
                  <Avatar
                    avatar={coordinator.profile.avatar}
                    color={coordinator.profile.color}
                    className="size-full"
                  />
                }
              />
            </SidebarMenuItem>
          )}
          {item("preferences", "Preferences", <SettingsIcon />)}
        </SidebarMenu>
      </SidebarFooter>
      <PrimaryResizeHandle />
    </Sidebar>
  );
}
