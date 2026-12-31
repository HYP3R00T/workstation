// The right end of a conversation's title bar: moving a loose one into a project, and what the place it stands in offers.
import type { Workspace } from "@workstation/protocol";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@workstation/ui";
import { FolderInputIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { workspaceApi } from "@/state/workspace/workspace.ts";

export function TitleControls({
  move,
  children,
}: {
  /** A loose chat: the projects it can move into. */
  move?: { workspace: Workspace; conversationId: number } | undefined;
  children?: ReactNode;
}) {
  return (
    <span className="ml-auto flex shrink-0 items-center gap-0.5">
      {move === undefined ? null : <MoveToProject {...move} />}
      {children}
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
              <ProjectIcon
                icon={project.icon}
                color={project.color}
                project={project.id}
              />
              {project.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
