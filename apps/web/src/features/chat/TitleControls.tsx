// The controls at the right end of a thread's title bar: the toolbox beside the work (files, review, git, terminal,
// processes, sub-agents, setup, and a side chat or fork), and in a split, a button that closes the pane. The board and
// overview live in the list's header.
import type { Project, Workspace } from "@workstation/protocol";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  IconButton,
} from "@workstation/ui";
import { FolderInputIcon, PanelRightIcon, XIcon } from "lucide-react";
import { useShortcut } from "@/commands/CommandProvider.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { usePaneClose, useToolbox } from "@/features/split/pane.tsx";

export function TitleControls({
  move,
}: {
  project?: Project | undefined;
  onSideChat?: (() => void) | undefined;
  /** A loose chat: the projects it can move into. */
  move?: { workspace: Workspace; conversationId: number } | undefined;
}) {
  const toolbox = useToolbox();
  const close = usePaneClose();
  const key = useShortcut("view.toggleRightPanel");
  const open = toolbox.open;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-0.5">
      {move === undefined ? null : <MoveToProject {...move} />}
      <IconButton
        label={open ? "Hide the toolbox" : "Show the toolbox"}
        {...(key === undefined ? {} : { shortcut: key })}
        side="bottom"
        aria-pressed={open}
        className={open ? "text-foreground" : undefined}
        onClick={() => toolbox.toggle()}
      >
        <PanelRightIcon />
      </IconButton>
      {close === undefined ? null : (
        <IconButton label="Close" side="bottom" onClick={close}>
          <XIcon />
        </IconButton>
      )}
    </span>
  );
}

/** Moves a loose chat into a project's first section, where its coordinator and threads are. */
function MoveToProject({
  workspace,
  conversationId,
}: {
  workspace: Workspace;
  conversationId: number;
}) {
  const projects = workspace.projects.filter(
    (project) =>
      project.studio === undefined &&
      workspace.sections.some((section) => section.projectId === project.id),
  );
  if (projects.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 text-muted-foreground"
          />
        }
      >
        <FolderInputIcon />
        Move to project
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Move into</DropdownMenuLabel>
          {projects.map((project) => (
            <DropdownMenuItem
              key={project.id}
              onClick={() => {
                const section = workspace.sections.find(
                  (item) => item.projectId === project.id,
                );
                if (section !== undefined)
                  void workspaceApi.updateConversation(conversationId, {
                    sectionId: section.id,
                  });
              }}
            >
              <ProjectIcon icon={project.icon} color={project.color} />
              {project.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
