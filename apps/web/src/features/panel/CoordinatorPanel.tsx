// A coordinator's toolbox: what it looks after.

import type {
  Project,
  RepositorySummary,
  Workspace,
} from "@workstation/protocol";
import { Badge, PanelHeader } from "@workstation/ui";
import { GitBranchIcon, LayoutGridIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { Notes } from "@/features/memory/Notes.tsx";
import { useStudios } from "@/features/studios/runtime.ts";
import { openProjectSettings } from "@/state/project-settings.ts";
import { runState, useUnreadSet } from "@/state/run-state.ts";
import { useShell } from "@/state/shell.ts";
import { placeOf } from "@/state/workspace.ts";
import { ReviewBranch } from "./GitView.tsx";
import { Count } from "./toolbox-parts.tsx";

/** Beside a project's coordinator: the project, what it is told, its threads by state, and its studios. */
export function CoordinatorPanel({
  workspace,
  project,
  repository,
  conversationId,
  close,
}: {
  workspace: Workspace | undefined;
  project: Project;
  repository: RepositorySummary | undefined;
  conversationId: number;
  close: ReactNode;
}) {
  const shell = useShell();
  const unread = useUnreadSet();
  const studios = useStudios();
  const threads =
    workspace?.conversations.filter(
      (item) =>
        item.archived !== true &&
        item.coordinatorOf === undefined &&
        placeOf(workspace, item.id).project?.id === project.id,
    ) ?? [];
  const count = (kinds: string[]) =>
    threads.filter((item) =>
      kinds.includes(runState(item, unread.has(item.id)).kind),
    ).length;
  const here =
    studios.list?.studios.filter((item) => item.projectId === project.id) ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader title="Project" actions={close} />
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pb-3">
        <button
          type="button"
          onClick={() => openProjectSettings(project.id)}
          className="flex flex-col gap-2 rounded-xl bg-card p-3 text-left outline-none hover:bg-card/80 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted [&_svg]:size-5">
              <ProjectIcon icon={project.icon} color={project.color} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">
                {project.name}
              </span>
              <span className="truncate font-mono text-xs text-muted-foreground">
                {project.folders[0]?.replace(/^\/home\/[^/]+/, "~")}
              </span>
            </span>
          </span>
          {repository === undefined ? null : (
            <span className="flex flex-wrap gap-1.5 text-xs">
              <Badge variant="secondary">
                <GitBranchIcon className="size-3" />
                {repository.branch ?? "detached"}
              </Badge>
              {repository.ahead === 0 ? null : (
                <Badge variant="secondary">{repository.ahead} ahead</Badge>
              )}
              <Badge variant={repository.changes === 0 ? "success" : "warning"}>
                {repository.changes === 0
                  ? "clean"
                  : `${repository.changes} changed`}
              </Badge>
            </span>
          )}
        </button>
        {repository === undefined ? null : (
          <ReviewBranch conversationId={conversationId} />
        )}
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs text-muted-foreground">
            What the Lead is told
          </h3>
          <button
            type="button"
            onClick={() => openProjectSettings(project.id)}
            className="line-clamp-4 rounded-lg px-1 text-left text-xs whitespace-pre-wrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {project.instructions?.trim() ||
              "Nothing yet. Add what every thread in this project should know."}
          </button>
        </section>
        <section className="flex flex-col gap-1">
          <h3 className="text-xs text-muted-foreground">
            What the Lead remembers
          </h3>
          <Notes workspace={workspace} scope={project.id} compact />
        </section>
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs text-muted-foreground">Threads</h3>
          <div className="grid grid-cols-3 gap-2">
            <Count
              value={count(["working"])}
              label="running"
              className="bg-info/12 text-info"
              onClick={() => shell.selectActivity("conversations")}
            />
            <Count
              value={count(["waiting", "failed"])}
              label="need you"
              className="bg-warning/12 text-warning"
              onClick={() => shell.selectActivity("inbox")}
            />
            <Count
              value={count(["unread"])}
              label="review"
              className="bg-review/12 text-review"
              onClick={() => shell.selectActivity("conversations")}
            />
          </div>
        </section>
        <section className="flex flex-col gap-1">
          <h3 className="text-xs text-muted-foreground">Studios here</h3>
          {here.map((studio) => (
            <button
              key={studio.id}
              type="button"
              onClick={() => shell.selectActivity("studios")}
              className="flex items-center gap-2 rounded-lg px-1 py-1 text-left text-sm outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LayoutGridIcon className="size-4 text-muted-foreground" />
              <span className="flex-1 truncate">{studio.name}</span>
              <span className="text-xs text-muted-foreground">
                {studio.enabled ? (studio.running ? "awake" : "asleep") : "off"}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => shell.openPreferences("studios")}
            className="flex items-center gap-2 rounded-lg px-1 py-1 text-left text-sm text-muted-foreground outline-none hover:bg-muted/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <PlusIcon className="size-4" />
            Add a studio…
          </button>
        </section>
      </div>
    </div>
  );
}
