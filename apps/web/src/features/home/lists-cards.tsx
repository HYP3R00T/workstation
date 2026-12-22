// The cards that list things: projects, studios and what comes up.

import { cn, StatusIcon } from "@workstation/ui";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { NextRow } from "@/features/schedules/NextRow.tsx";
import { useSchedules } from "@/features/schedules/use-schedules.ts";
import {
  openStudio,
  studiosWithScreens,
  useStudios,
} from "@/features/studios/runtime.ts";
import { useWidgetHost } from "@/features/widgets/widgets.ts";
import { useNow } from "@/lib/use-now.ts";
import { openProjectPage } from "@/state/project-page.ts";
import { useShell } from "@/state/shell.ts";
import { placeOf } from "@/state/workspace.ts";
import { Quiet } from "./card.tsx";
import { ROW } from "./WorkingNow.tsx";

/** Each project with its count of what runs. */
export function Projects() {
  const shell = useShell();
  const { workspace, board } = useWidgetHost();
  const onProject = (id: string) => {
    shell.selectActivity("conversations");
    openProjectPage(id, "overview");
  };
  const runningIn = (projectId: string) =>
    board.working.filter(
      (card) =>
        placeOf(workspace, card.conversation.id).project?.id === projectId,
    ).length;
  return (
    <>
      {workspace.projects.length === 0 ? (
        <Quiet>No projects yet. A folder becomes one.</Quiet>
      ) : (
        <ul className="flex flex-col">
          {workspace.projects.slice(0, 5).map((project) => {
            const running = runningIn(project.id);
            return (
              <li key={project.id}>
                <button
                  type="button"
                  className={ROW}
                  onClick={() => onProject(project.id)}
                >
                  <ProjectIcon icon={project.icon} color={project.color} />
                  <span className="min-w-0 flex-1 truncate">
                    {project.name}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-xs",
                      running > 0 ? "text-info" : "text-muted-foreground",
                    )}
                  >
                    {running > 0 ? `${running} running` : "quiet"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function Studios() {
  const shell = useShell();
  const { list, loaded } = useStudios();
  const on = studiosWithScreens(list).filter((studio) => studio.enabled);
  return (
    <>
      {on.length === 0 ? (
        <Quiet>No studio is on. Studios turn on in Preferences.</Quiet>
      ) : (
        <ul className="flex flex-col">
          {on.map((studio) => {
            const screen = loaded[studio.id]?.added.screens[0];
            return (
              <li key={studio.id}>
                <button
                  type="button"
                  className={ROW}
                  onClick={() =>
                    screen === undefined
                      ? shell.selectActivity("studios")
                      : openStudio({
                          studio: studio.id,
                          screen: screen.id,
                          params: {},
                        })
                  }
                >
                  <StatusIcon
                    status={screen === undefined ? "asleep" : "awake"}
                    dot
                  />
                  <span className="min-w-0 flex-1 truncate">{studio.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {screen === undefined ? "asleep" : "awake"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export function ComingUp() {
  const now = useNow(30_000);
  const store = useSchedules();
  const next = (store.schedules ?? [])
    .filter((schedule) => schedule.nextAt !== undefined)
    .sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))
    .slice(0, 4);
  return (
    <>
      {store.schedules === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : next.length === 0 ? (
        <Quiet>Nothing scheduled.</Quiet>
      ) : (
        <ul className="flex flex-col">
          {next.map((schedule) => (
            <NextRow key={schedule.id} schedule={schedule} now={now} />
          ))}
        </ul>
      )}
    </>
  );
}
