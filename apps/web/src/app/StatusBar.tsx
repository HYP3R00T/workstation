// The status bar along the bottom of the window, as in VS Code and Zed: the sidebar toggles at its ends, and
// what is happening now in between: the machine and its connection, whether the agent is answering. Launchers
// live in the primary sidebar, and the model under the message box, not here.
import {
  LoaderCircleIcon,
  PanelLeftDashedIcon,
  PanelLeftIcon,
  PanelRightIcon,
} from "lucide-react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { ControlButton } from "@/components/ControlButton.tsx";
import { STATUS, StatusDot } from "@/components/StatusDot.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useSidebar } from "@/components/ui/sidebar.tsx";
import type { Status } from "@/features/chat/use-conversation.ts";
import { LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { useShell } from "./shell.tsx";

export function StatusBar({ status, busy }: { status: Status; busy: boolean }) {
  const shell = useShell();
  const keys = {
    primary: useShortcut("view.togglePrimarySidebar"),
    secondary: useShortcut("view.toggleSecondarySidebar"),
    right: useShortcut("view.toggleRightPanel"),
  };
  const phone = useSidebar().isMobile;
  const primaryOpen = shell.isOpen("primary");
  const secondaryOpen = shell.isOpen("secondary");
  const rightOpen = shell.isOpen("right");
  return (
    <footer className="flex h-8 shrink-0 items-center gap-1 px-1.5 text-xs text-muted-foreground">
      <ControlButton
        label={
          phone
            ? primaryOpen
              ? "Close the sidebar"
              : "Open the sidebar"
            : primaryOpen
              ? "Shrink the sidebar to icons"
              : "Expand the sidebar"
        }
        shortcut={keys.primary}
        aria-expanded={primaryOpen}
        aria-controls="sidebar-primary"
        className={primaryOpen ? "text-foreground" : undefined}
        onClick={() => shell.toggle("primary")}
      >
        <PanelLeftIcon />
      </ControlButton>
      <ControlButton
        label={`${secondaryOpen ? "Hide" : "Show"} the side list`}
        shortcut={keys.secondary}
        aria-expanded={secondaryOpen}
        aria-controls="sidebar-secondary"
        className={secondaryOpen ? "text-foreground" : undefined}
        onClick={() => shell.toggle("secondary")}
      >
        <PanelLeftDashedIcon />
      </ControlButton>
      <Button
        variant="ghost"
        size="xs"
        title={`${LOCAL_MACHINE.name}: ${STATUS[status].label}. Manage machines`}
        onClick={() => {
          if (shell.activity !== "machines" || !secondaryOpen) {
            shell.selectActivity("machines");
          }
        }}
        className="ml-1 gap-1.5 px-1.5 font-normal text-muted-foreground hover:bg-sidebar-accent"
      >
        <StatusDot status={status} />
        <span role="status">
          <span className="hidden sm:inline">{LOCAL_MACHINE.name} · </span>
          {STATUS[status].short}
        </span>
      </Button>
      {busy ? (
        <span className="flex items-center gap-1.5 px-1.5" role="status">
          <LoaderCircleIcon className="size-3.5 animate-spin" />
          Answering
        </span>
      ) : null}
      <div className="flex-1" />
      <ControlButton
        label={`${rightOpen ? "Hide" : "Show"} the inspector`}
        shortcut={keys.right}
        aria-expanded={rightOpen}
        aria-controls="sidebar-right"
        className={rightOpen ? "text-foreground" : undefined}
        onClick={() => shell.toggle("right")}
      >
        <PanelRightIcon />
      </ControlButton>
    </footer>
  );
}
