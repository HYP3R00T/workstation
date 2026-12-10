// The top of the primary sidebar: the selected machine, the scope of everything below it (its conversations,
// its studios). It shows the machine's connection, and opens a menu to switch machines, add one (later) or
// manage them. Only this computer's Core exists now; the menu says what comes later instead of pretending.
import {
  CheckIcon,
  ChevronsUpDownIcon,
  LaptopIcon,
  LogOutIcon,
  MonitorSmartphoneIcon,
  PlusIcon,
  ServerCogIcon,
} from "lucide-react";
import { STATUS, StatusDot } from "@/components/StatusDot.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar.tsx";
import { signOut } from "@/features/account/sign-out.ts";
import type { Status } from "@/features/chat/use-conversation.ts";
import { knownMachines, type Machine } from "./machines.ts";

export function MachineSwitcher({
  machine,
  status,
  onManage,
  onShowBrowsers,
}: {
  machine: Machine;
  status: Status;
  onManage: () => void;
  onShowBrowsers: () => void;
}) {
  const { isMobile } = useSidebar();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                tooltip={`${machine.name}: ${STATUS[status].label}`}
                className="aria-expanded:bg-sidebar-accent"
              />
            }
          >
            <span className="relative grid size-8 shrink-0 place-items-center rounded-md bg-muted text-foreground">
              <LaptopIcon className="size-4" />
              <StatusDot
                status={status}
                // Inside the icon's corner, so the icon rail, which clips what sticks out, shows it whole.
                className="absolute right-0.5 bottom-0.5 ring-2 ring-background"
              />
            </span>
            <span className="grid min-w-0 flex-1 text-left leading-tight">
              <span className="truncate text-sm font-medium">
                {machine.name}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {STATUS[status].short}
              </span>
            </span>
            <ChevronsUpDownIcon className="ml-auto text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side={isMobile ? "bottom" : "right"}
            align="start"
            className="min-w-60"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel>Machines</DropdownMenuLabel>
              {knownMachines().map((item) => (
                <DropdownMenuItem key={item.id}>
                  <LaptopIcon />
                  <span className="grid leading-tight">
                    {item.name}
                    <span className="text-xs text-muted-foreground">
                      {STATUS[status].short} · {window.location.host}
                    </span>
                  </span>
                  {item.id === machine.id ? (
                    <CheckIcon className="ml-auto" />
                  ) : null}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem disabled>
                <PlusIcon />
                Add a machine (comes later)
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onManage}>
              <ServerCogIcon />
              Manage machines
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onShowBrowsers}>
              <MonitorSmartphoneIcon />
              Signed-in browsers
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => void signOut()}
            >
              <LogOutIcon />
              Sign out of this browser
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
