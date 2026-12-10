// The Machines list, in the secondary sidebar: the Cores this browser is connected to, with their state; the
// selected one is the machine whose conversations and studios the other lists show. Only this computer's Core
// exists now; connecting to a Core on another machine comes later, and the button says so instead of pretending.
import {
  EllipsisIcon,
  LaptopIcon,
  LogOutIcon,
  MonitorSmartphoneIcon,
  PlusIcon,
} from "lucide-react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { SidebarHeader } from "@/components/SidebarHeader.tsx";
import { STATUS, StatusDot } from "@/components/StatusDot.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { signOut } from "@/features/account/sign-out.ts";
import type { Status } from "@/features/chat/use-conversation.ts";
import { knownMachines, LOCAL_MACHINE } from "./machines.ts";

export function MachinesPanel({
  status,
  onShowBrowsers,
}: {
  status: Status;
  onShowBrowsers: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <SidebarHeader title="Machines">
        <ControlButton
          label="Connecting to a Core on another machine comes later"
          side="bottom"
          disabled
        >
          <PlusIcon />
        </ControlButton>
      </SidebarHeader>
      <ul className="flex flex-col gap-0.5 px-1.5">
        {knownMachines().map((machine) => (
          <li key={machine.id}>
            <div
              aria-current={
                machine.id === LOCAL_MACHINE.id ? "true" : undefined
              }
              className="group flex items-center gap-2.5 rounded-lg px-2 py-2 aria-current:bg-sidebar-accent aria-current:text-sidebar-accent-foreground"
            >
              <span className="relative grid size-8 shrink-0 place-items-center rounded-md bg-muted">
                <LaptopIcon className="size-4" />
                <StatusDot
                  status={status}
                  className="absolute -right-0.5 -bottom-0.5 ring-2 ring-sidebar-accent"
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {machine.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {STATUS[status].short} · {window.location.host}
                </span>
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`${machine.name} actions`}
                      className="text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-background focus-visible:opacity-100 aria-expanded:opacity-100"
                    />
                  }
                >
                  <EllipsisIcon className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-52">
                  <DropdownMenuItem onClick={onShowBrowsers}>
                    <MonitorSmartphoneIcon />
                    Signed-in browsers
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => void signOut()}
                  >
                    <LogOutIcon />
                    Sign out of this browser
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-auto px-3 pb-3 text-xs leading-relaxed text-muted-foreground">
        Each machine runs its own Core, with its own providers and
        conversations. Cores on other machines will be listed here once a
        browser can connect to more than one.
      </p>
    </div>
  );
}
