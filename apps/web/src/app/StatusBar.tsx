// The status bar along the bottom of the window, as in VS Code and Zed: the sidebar toggles at its ends, and
// what is happening now in between: whether the agent is answering, the open conversation's context at the right. Launchers
// live in the primary sidebar, and the model under the message box, not here; the coordinator, wanted from anywhere,
// opens from both.
import type { UsageSummary, Workspace } from "@workstation/protocol";
import { ControlButton, useSidebar } from "@workstation/ui";
import {
  Columns2Icon,
  LoaderCircleIcon,
  Maximize2Icon,
  Minimize2Icon,
  PanelLeftDashedIcon,
  PanelLeftIcon,
  PanelRightIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { ContextMeter } from "@/features/setup/ContextMeter.tsx";
import { ReportsButton } from "@/features/tasks/ReportsButton.tsx";
import { TasksButton } from "@/features/tasks/TasksButton.tsx";
import { toggleTerminal, useTerminalOpen } from "@/features/terminal/panel.ts";
import { useShell } from "./shell.tsx";

export function StatusBar({
  busy,
  workspace,
  conversationId,
  usage,
}: {
  busy: boolean;
  /** For the task panel. */
  workspace?: Workspace | undefined;
  /** The open conversation, for the context meter. */
  conversationId?: number | undefined;
  usage?: UsageSummary | undefined;
}) {
  const shell = useShell();
  const keys = {
    primary: useShortcut("view.togglePrimarySidebar"),
    secondary: useShortcut("view.toggleSecondarySidebar"),
    right: useShortcut("view.toggleRightPanel"),
    panel: useShortcut("view.togglePanel"),
    coordinator: useShortcut("coordinator.toggle"),
    focus: useShortcut("view.toggleFocus"),
    terminal: useShortcut("view.toggleTerminal"),
  };
  const terminalOpen = useTerminalOpen();
  const phone = useSidebar().isMobile;
  const primaryOpen = shell.isOpen("primary");
  const secondaryOpen = shell.isOpen("secondary");
  const rightOpen = shell.isOpen("right");
  const conversation = workspace?.conversations.find(
    (item) => item.id === conversationId,
  );
  const section = workspace?.sections.find(
    (item) => item.id === conversation?.sectionId,
  );
  const project = workspace?.projects.find(
    (item) => item.id === section?.projectId,
  );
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
      {busy ? (
        <span
          className="flex items-center px-1.5"
          role="status"
          title="Answering"
        >
          <LoaderCircleIcon className="size-3.5 animate-spin" />
          <span className="sr-only">Answering</span>
        </span>
      ) : null}
      <TasksButton
        tasks={workspace?.tasks ?? []}
        conversations={workspace?.conversations ?? []}
      />
      <ReportsButton
        reports={workspace?.reports ?? []}
        conversations={workspace?.conversations ?? []}
      />
      {project === undefined ? null : (
        <>
          <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />
          <span className="hidden truncate rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px] text-foreground/80 sm:inline-flex">
            {project.name}
          </span>
        </>
      )}
      <div className="flex-1" />
      {shell.focus ? (
        <span className="mr-1 rounded-md bg-muted/60 px-1.5 py-0.5 text-[11px] text-foreground/80">
          Focus
        </span>
      ) : null}
      {shell.conversationPanes ? (
        <>
          <ContextMeter
            conversationId={conversationId}
            busy={busy}
            usage={usage}
          />
          <span aria-hidden className="mx-1 h-3.5 w-px shrink-0 bg-border" />
          <ControlButton
            label={`${shell.panelOpen ? "Hide" : "Show"} the panel`}
            shortcut={keys.panel}
            aria-expanded={shell.panelOpen}
            aria-controls="work-panel"
            className={shell.panelOpen ? "text-foreground" : undefined}
            onClick={() => shell.togglePanel()}
          >
            <Columns2Icon />
          </ControlButton>
          <ControlButton
            label={`${rightOpen ? "Hide" : "Show"} the setup`}
            shortcut={keys.right}
            aria-expanded={rightOpen}
            aria-controls="sidebar-right"
            className={rightOpen ? "text-foreground" : undefined}
            onClick={() => shell.toggle("right")}
          >
            <PanelRightIcon />
          </ControlButton>
        </>
      ) : null}
      <ControlButton
        label={`${terminalOpen ? "Hide" : "Show"} the terminal`}
        shortcut={keys.terminal}
        aria-pressed={terminalOpen}
        className={terminalOpen ? "text-foreground" : undefined}
        onClick={() => toggleTerminal()}
      >
        <SquareTerminalIcon />
      </ControlButton>
      <ControlButton
        label={shell.focus ? "Leave focus mode" : "Focus on the conversation"}
        shortcut={keys.focus}
        aria-pressed={shell.focus}
        className={shell.focus ? "text-foreground" : undefined}
        onClick={() => shell.toggleFocus()}
      >
        {shell.focus ? <Minimize2Icon /> : <Maximize2Icon />}
      </ControlButton>
    </footer>
  );
}
