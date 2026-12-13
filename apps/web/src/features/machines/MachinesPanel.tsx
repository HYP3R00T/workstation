import { cn } from "cn";
// The Machines list, in the secondary sidebar: the Cores this browser is connected to, with their state; the
// selected one is the machine whose conversations and studios the other lists show. Only this computer's Core
// exists now; connecting to a Core on another machine comes later, and the button says so instead of pretending.

import {
  Button,
  ControlButton,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workstation/ui";
import {
  EllipsisIcon,
  LaptopIcon,
  LogOutIcon,
  MonitorSmartphoneIcon,
  PlusIcon,
} from "lucide-react";
import { STATUS } from "@/components/status.ts";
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
      <div className="flex h-10 shrink-0 items-center justify-end gap-0.5 pr-1.5 pl-3">
        <ControlButton
          label="Connecting to a Core on another machine comes later"
          side="bottom"
          disabled
        >
          <PlusIcon />
        </ControlButton>
      </div>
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
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    STATUS[status].dot,
                    "absolute -right-0.5 -bottom-0.5 ring-2 ring-sidebar-accent",
                  )}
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
    </div>
  );
}
