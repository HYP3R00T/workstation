// A project's page in the main area, with two tabs. Overview says what is happening: what
// needs you, the latest results, the repository, the schedules coming up and the open pull requests and issues. Board lays every conversation out by state.

import type { Workspace } from "@workstation/protocol";
import { Button, PageHeader } from "@workstation/ui";
import {
  BotIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  SquareKanbanIcon,
  SquarePenIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { useNow } from "@/lib/use-now.ts";
import { useUnreadSet } from "@/state/conversations/run-state.ts";
import {
  openProjectPage,
  type ProjectTab,
} from "@/state/window/project-page.ts";
import { openProjectSettings } from "@/state/window/project-settings.ts";
import { boardOf } from "@/state/workspace/board.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";
import { Overview } from "./Overview.tsx";
import { ProjectBoard } from "./ProjectBoard.tsx";

export function ProjectPage({
  workspace,
  projectId,
  tab,
  onOpen,
  onNew,
}: {
  workspace: Workspace | undefined;
  projectId: string;
  tab: ProjectTab;
  onOpen: (id: number) => void;
  /** Opens a new conversation in a section of the project. */
  onNew: (sectionId: string) => void;
}) {
  const unread = useUnreadSet();
  const now = useNow(30_000);
  const project = workspace?.projects.find((item) => item.id === projectId);
  if (workspace === undefined || project === undefined)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <PageHeader trail={["Project"]} />
        <p className="px-6 py-5 text-sm text-muted-foreground">
          This project is gone.
        </p>
      </div>
    );
  const board = boardOf(workspace, projectId, unread);
  const firstSection = workspace.sections.find(
    (section) => section.projectId === projectId,
  );
  const tabs: { id: ProjectTab; label: string; icon: ReactNode }[] = [
    { id: "overview", label: "Overview", icon: <LayoutDashboardIcon /> },
    { id: "board", label: "Board", icon: <SquareKanbanIcon /> },
  ];
  // A narrow window has room for the icons only.
  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <PageHeader
        trail={[
          <>
            <ProjectIcon
              icon={project.icon}
              color={project.color}
              project={project.id}
            />
            {project.name}
          </>,
        ]}
        actions={
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              {firstSection === undefined ? null : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onNew(firstSection.id)}
                >
                  <SquarePenIcon />
                  <span className="max-sm:sr-only">New conversation</span>
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  void workspaceApi
                    .openProjectCoordinator(projectId)
                    .then((result) => {
                      if ("id" in result) onOpen(result.id);
                    })
                }
              >
                <BotIcon />
                <span className="max-sm:sr-only">Lead</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openProjectSettings(projectId)}
              >
                <SettingsIcon />
                <span className="max-sm:sr-only">Settings</span>
              </Button>
            </div>
            <span aria-hidden className="h-5 w-px bg-border" />
            <div role="tablist" className="flex items-center gap-1">
              {tabs.map((item) => (
                <Button
                  key={item.id}
                  role="tab"
                  aria-selected={tab === item.id}
                  variant={tab === item.id ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => openProjectPage(projectId, item.id)}
                >
                  {item.icon}
                  <span className="max-sm:sr-only">{item.label}</span>
                </Button>
              ))}
            </div>
          </div>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="flex w-full flex-col gap-6">
          {tab === "board" ? (
            <ProjectBoard board={board} now={now} onOpen={onOpen} />
          ) : (
            <Overview
              workspace={workspace}
              projectId={projectId}
              board={board}
              now={now}
              onOpen={onOpen}
              onNew={
                firstSection === undefined
                  ? undefined
                  : () => onNew(firstSection.id)
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
