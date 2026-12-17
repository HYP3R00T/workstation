// The control space at the right end of a conversation's title bar: a side chat, and the project's pages when it has a
// project. The
// panes' own toggles stay in the status bar, at the same edge as the panes, as the sidebars' toggles do on the left.
import type { Project } from "@workstation/protocol";
import { ControlButton } from "@workstation/ui";
import {
  LayoutDashboardIcon,
  MessagesSquareIcon,
  SquareKanbanIcon,
} from "lucide-react";
import { openProjectPage } from "@/features/projects/project-page.ts";

export function TitleControls({
  project,
  onSideChat,
}: {
  project?: Project | undefined;
  /** Opens a side chat about this conversation, when it can have one. */
  onSideChat?: (() => void) | undefined;
}) {
  if (project === undefined && onSideChat === undefined) return null;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-0.5">
      {onSideChat === undefined ? null : (
        <ControlButton
          label="Ask on the side"
          side="bottom"
          variant="ghost"
          size="icon-sm"
          onClick={onSideChat}
        >
          <MessagesSquareIcon />
        </ControlButton>
      )}
      {project === undefined ? null : (
        <>
          <ControlButton
            label={`${project.name} overview`}
            side="bottom"
            variant="ghost"
            size="icon-sm"
            onClick={() => openProjectPage(project.id, "overview")}
          >
            <LayoutDashboardIcon />
          </ControlButton>
          <ControlButton
            label={`${project.name} board`}
            side="bottom"
            variant="ghost"
            size="icon-sm"
            onClick={() => openProjectPage(project.id, "board")}
          >
            <SquareKanbanIcon />
          </ControlButton>
        </>
      )}
    </span>
  );
}
