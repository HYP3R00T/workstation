// The primary sidebar, the app's spine. At the top, the selected machine, which scopes everything below it; then
// that machine's sections, Conversations and Studios, like VS Code's activity bar; Preferences at the bottom.
// Choosing a section shows its list in the secondary sidebar; choosing the selected one again hides that list. The
// coordinator opens from its entry above Preferences. The sidebar toggles between icons with labels and a slim icon rail
// (Mod+B), and its edge resizes it; it never hides.
import {
  PREFERENCE_TABS,
  type PreferenceTab,
} from "@workstation/protocol/settings";
import {
  EllipsisIcon,
  LayoutGridIcon,
  LoaderCircleIcon,
  MessagesSquareIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import {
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
} from "@/components/ui/sidebar.tsx";
import type { Status } from "@/features/chat/use-conversation.ts";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import type { CoordinatorControl } from "@/features/coordinator/CoordinatorWindow.tsx";
import { MachineSwitcher } from "@/features/machines/MachineSwitcher.tsx";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { PrimaryResizeHandle } from "./PrimaryResizeHandle.tsx";
import { type Activity, useShell } from "./shell.tsx";

/** The Preferences pages a quick way in is useful for, beyond Preferences itself. */
const MORE: readonly PreferenceTab[] = [
  "agentdefs",
  "skills",
  "tools",
  "instructions",
  "hooks",
  "keyboard",
];

export function PrimarySidebar({
  status,
  busy,
  coordinator,
}: {
  status: Status;
  busy: boolean;
  /** The coordinator's window and who it is; its entry sits above Preferences. */
  coordinator: CoordinatorControl;
}) {
  const shell = useShell();
  const sidebar = useSidebar();
  const coordinatorKey = useShortcut("coordinator.toggle");
  const keys: Partial<Record<Activity, string | undefined>> = {
    conversations: useShortcut("view.showConversations"),
    studios: useShortcut("view.showStudios"),
    preferences: useShortcut("preferences.open"),
  };
  const item = (
    activity: Activity,
    label: string,
    icon: ReactNode,
    badge?: ReactNode,
  ) => {
    const selected = shell.activity === activity;
    const key = keys[activity];
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={key ? `${label} (${key})` : label}
          isActive={selected}
          aria-pressed={selected}
          className="[&>svg]:size-[18px] data-active:[&_svg]:text-sidebar-primary"
          aria-controls="sidebar-secondary"
          onClick={() => {
            if (sidebar.isMobile) sidebar.setOpenMobile(false);
            shell.selectActivity(activity);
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
          onShowBrowsers={() => shell.openPreferences("account")}
        />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu className="gap-1">
            {item(
              "conversations",
              "Conversations",
              busy ? (
                <LoaderCircleIcon className="animate-spin text-sidebar-primary" />
              ) : (
                <MessagesSquareIcon />
              ),
            )}
            {item("studios", "Studios", <LayoutGridIcon />)}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu className="gap-1">
          {coordinator.profile === undefined ? null : (
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip={
                  coordinatorKey
                    ? `${coordinator.profile.name} (${coordinatorKey})`
                    : coordinator.profile.name
                }
                isActive={coordinator.open}
                aria-pressed={coordinator.open}
                onClick={() => {
                  if (sidebar.isMobile) sidebar.setOpenMobile(false);
                  coordinator.toggle();
                }}
              >
                <Avatar
                  avatar={coordinator.profile.avatar}
                  color={coordinator.profile.color}
                  className="size-[18px]"
                />
                <span>{coordinator.profile.name}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<SidebarMenuButton tooltip="More" />}
              >
                <EllipsisIcon />
                <span>More</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="right"
                align="end"
                className="min-w-44"
              >
                {MORE.map((id) => (
                  <DropdownMenuItem
                    key={id}
                    onClick={() => shell.openPreferences(id)}
                  >
                    {PREFERENCE_TABS.find((tab) => tab.id === id)?.title ?? id}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
          {item("preferences", "Preferences", <SettingsIcon />)}
        </SidebarMenu>
      </SidebarFooter>
      <PrimaryResizeHandle />
    </Sidebar>
  );
}
