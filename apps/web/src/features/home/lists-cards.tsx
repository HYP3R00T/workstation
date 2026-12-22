// The cards that list things: projects, studios, what arrived and what comes up.

import type { Workspace } from "@workstation/protocol";
import { cn, StatusIcon } from "@workstation/ui";
import { ClockIcon, FolderIcon, InboxIcon, LayoutGridIcon } from "lucide-react";
import { useShell } from "@/app/shell-context.ts";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { placeOf } from "@/features/conversations/workspace.ts";
import { chooseEntry, useEntries } from "@/features/inbox/inbox-entries.ts";
import type { Board } from "@/features/projects/board.ts";
import { ago } from "@/features/projects/ProjectBoard.tsx";
import { nextText } from "@/features/schedules/form.ts";
import { useSchedules } from "@/features/schedules/use-schedules.ts";
import { openStudio, useStudios } from "@/features/studios/runtime.ts";
import { Card, Quiet } from "./card.tsx";
import { ROW } from "./WorkingNow.tsx";

/** Each project with its count of what runs or waits. */
export function Projects({
  workspace,
  board,
  onProject,
}: {
  workspace: Workspace;
  board: Board;
  onProject: (id: string) => void;
}) {
  const of = (projectId: string, cards: Board[keyof Board]) =>
    cards.filter(
      (card) =>
        placeOf(workspace, card.conversation.id).project?.id === projectId,
    ).length;
  return (
    <Card icon={<FolderIcon />} title="Projects">
      {workspace.projects.length === 0 ? (
        <Quiet>No projects yet. A folder becomes one.</Quiet>
      ) : (
        <ul className="flex flex-col">
          {workspace.projects.slice(0, 5).map((project) => {
            const running = of(project.id, board.working);
            const waiting = of(project.id, [...board.waiting, ...board.failed]);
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
                      waiting > 0
                        ? "text-warning"
                        : running > 0
                          ? "text-info"
                          : "text-muted-foreground",
                    )}
                  >
                    {waiting > 0
                      ? `${waiting} need${waiting === 1 ? "s" : ""} you`
                      : running > 0
                        ? `${running} running`
                        : "quiet"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function Studios() {
  const shell = useShell();
  const { list, loaded } = useStudios();
  const on = list?.studios.filter((studio) => studio.enabled) ?? [];
  return (
    <Card icon={<LayoutGridIcon />} title="Studios">
      {on.length === 0 ? (
        <Quiet>No studio is on. Studios turn on in Preferences.</Quiet>
      ) : (
        <ul className="flex flex-col">
          {on.map((studio) => {
            const screen = loaded[studio.id]?.screens[0];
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
    </Card>
  );
}

export function Arrived({
  workspace,
  now,
  onOpen,
}: {
  workspace: Workspace;
  now: number;
  onOpen: () => void;
}) {
  // The same entries as the Inbox: what needs you first, then the rest of today.
  const { entries } = useEntries(workspace);
  const items = [
    ...entries.needs,
    ...entries.today.filter((entry) => !entries.needs.includes(entry)),
  ].slice(0, 4);
  return (
    <Card icon={<InboxIcon />} title="Inbox">
      {items.length === 0 ? (
        <Quiet>
          Nothing arrived. Questions, failures and reports land here.
        </Quiet>
      ) : (
        <ul className="flex flex-col">
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                className={ROW}
                onClick={() => {
                  chooseEntry(item.key);
                  onOpen();
                }}
              >
                {entries.needs.includes(item) ? (
                  <StatusIcon status="waiting" dot />
                ) : null}
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    item.unread && "font-semibold",
                  )}
                >
                  {item.title}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {ago(item.at, now)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function ComingUp({ now }: { now: number }) {
  const store = useSchedules();
  const next = (store.schedules ?? [])
    .filter((schedule) => schedule.nextAt !== undefined)
    .sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0))
    .slice(0, 4);
  return (
    <Card icon={<ClockIcon />} title="Coming up">
      {store.schedules === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : next.length === 0 ? (
        <Quiet>Nothing scheduled.</Quiet>
      ) : (
        <ul className="flex flex-col gap-1">
          {next.map((schedule) => (
            <li key={schedule.id} className="flex items-baseline gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {schedule.title ?? schedule.prompt}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {nextText(schedule, now)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
