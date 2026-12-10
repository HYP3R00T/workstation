// The primary sidebar, the app's spine. At the top, the selected machine, which scopes everything below it; then
// that machine's sections, Conversations and Studios, like VS Code's activity bar; Preferences at the bottom.
// Choosing a section shows its list in the secondary sidebar; choosing the selected one again hides that list. The
// sidebar toggles between icons with labels and a slim icon rail (Mod+B), and its edge resizes it; it never hides.
import {
  LayoutGridIcon,
  LoaderCircleIcon,
  MessagesSquareIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar.tsx";
import type { Status } from "@/features/chat/use-conversation.ts";
import { MachineSwitcher } from "@/features/machines/MachineSwitcher.tsx";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { PrimaryResizeHandle } from "./PrimaryResizeHandle.tsx";
import { type Activity, useShell } from "./shell.tsx";

export function PrimarySidebar({
  status,
  busy,
}: {
  status: Status;
  busy: boolean;
}) {
  const shell = useShell();
  const sidebar = useSidebar();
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
      className="border-r border-sidebar-border"
    >
      <SidebarHeader className="border-b border-sidebar-border">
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
          <SidebarGroupLabel>On this machine</SidebarGroupLabel>
          <SidebarMenu>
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
      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          {item("preferences", "Preferences", <SettingsIcon />)}
        </SidebarMenu>
      </SidebarFooter>
      <PrimaryResizeHandle />
    </Sidebar>
  );
}
