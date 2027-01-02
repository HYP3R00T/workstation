// Under Athena on Home: every project with what it asks, does now or last did and what it spent this week, then
// the agents that work for Athena and the conversations outside every project.
import type {
  ConversationInfo,
  Project,
  Workspace,
} from "@workstation/protocol";
import { Button, cn, IconButton, StatusIcon } from "@workstation/ui";
import {
  LayoutGridIcon,
  MessageCircleIcon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { AgentFace } from "@/components/faces/AgentFace.tsx";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { useDoing } from "@/features/conversation/chat/steps/use-doing.ts";
import {
  looseTalks,
  team,
} from "@/features/conversation/conversation-list/in-project.ts";
import { useListActions } from "@/features/conversation/conversation-list/list-actions.tsx";
import {
  conversationMenu,
  projectMenu,
  WithContextMenu,
} from "@/features/conversation/conversation-list/list-menus.tsx";
import type {
  Actions,
  Entry,
} from "@/features/conversation/conversation-list/list-types.ts";
import { RunStateDot } from "@/features/conversation/conversation-list/RunStateMark.tsx";
import { ago } from "@/lib/ago.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { markState } from "@/state/conversations/run-state.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { compactTokens } from "@/state/core/machine.ts";
import { asksBehind, openStudioIn } from "@/state/window/tabs.ts";
import { spaceNow } from "@/state/workspace/space-now.ts";
import { type SpaceState, spaceState } from "@/state/workspace/space-state.ts";
import { ON_DEMAND } from "./HomeCard.tsx";

/** How many conversations without a project it names at first. */
const MOST = 5;

export function Projects({ workspace }: { workspace: Workspace }) {
  const { actions, dialogs } = useListActions();
  const now = useNow(30_000);
  const [all, setAll] = useState(false);
  const week = useWeek(now);
  const projects = workspace.projects
    .map((project) => ({
      project,
      state: spaceState(workspace, project.id, actions.unread),
    }))
    .sort((a, b) => (b.state.usedAt ?? 0) - (a.state.usedAt ?? 0));
  const loose = looseTalks(workspace)
    .filter((item) => item.archived !== true && item.sideOf === undefined)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const members = team(workspace);
  const shown = all ? loose : loose.slice(0, MOST);
  return (
    <div className="group/section mx-auto w-full max-w-3xl px-5 pb-8">
      <div className="mb-1 flex min-h-8 items-center gap-2 px-3.5">
        <h2 className="flex-1 text-[15px] font-medium">Projects</h2>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            "text-muted-foreground",
            projects.length > 0 && ON_DEMAND,
          )}
          onClick={() => actions.editProject(undefined)}
        >
          <PlusIcon />
          New project
        </Button>
        {week === undefined || projects.length === 0 ? null : (
          <span className="text-[13px] text-muted-foreground">
            Tokens this week
          </span>
        )}
      </div>
      <ul>
        {projects.map(({ project, state }) => (
          <ProjectRow
            key={project.id}
            project={project}
            state={state}
            workspace={workspace}
            actions={actions}
            now={now}
            tokens={week && (week[project.id] ?? 0)}
          />
        ))}
      </ul>
      {members.length === 0 ? null : (
        <>
          <h2 className="mt-5 mb-1 flex min-h-8 items-center pl-3.5 text-sm font-medium text-muted-foreground">
            Team
          </h2>
          <ul>
            {members.map((item) => (
              <TalkRow
                key={item.id}
                talk={item}
                workspace={workspace}
                actions={actions}
                now={now}
              />
            ))}
          </ul>
        </>
      )}
      {loose.length === 0 ? null : (
        <div className="mt-5 mb-1 flex min-h-8 items-center justify-between pr-2.5 pl-3.5">
          <h2 className="text-sm font-medium text-muted-foreground">
            No project
          </h2>
          <IconButton
            label="New conversation"
            className={ON_DEMAND}
            onClick={() => actions.newConversation(undefined)}
          >
            <SquarePenIcon />
          </IconButton>
        </div>
      )}
      <ul>
        {shown.map((item) => (
          <TalkRow
            key={item.id}
            talk={item}
            workspace={workspace}
            actions={actions}
            now={now}
          />
        ))}
      </ul>
      {shown.length === loose.length ? null : (
        <Button
          variant="ghost"
          size="sm"
          className="ml-7 text-muted-foreground"
          onClick={() => setAll(true)}
        >
          {loose.length - shown.length} more
        </Button>
      )}
      {dialogs}
    </div>
  );
}

/** Tokens of the last seven days by project, as the status bar counts a week; undefined with a Core that cannot tell. */
function useWeek(now: number): Record<string, number> | undefined {
  const since = new Date(now);
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - 6);
  return useFetched<{ tokens: Record<string, number> }>(
    `/api/usage/projects?since=${since.getTime()}`,
    60_000,
  ).value?.tokens;
}

function ProjectRow({
  project,
  state,
  workspace,
  actions,
  now,
  tokens,
}: {
  project: Project;
  state: SpaceState;
  workspace: Workspace;
  actions: Actions;
  now: number;
  /** What it spent this week. */
  tokens: number | undefined;
}) {
  const { studio } = project;
  const sections = workspace.sections.filter(
    (item) => item.projectId === project.id,
  );
  return (
    <HomeRow
      icon={
        <ProjectIcon
          icon={project.icon}
          color={project.color}
          project={project.id}
          className="size-4"
        />
      }
      name={project.name}
      state={
        <Now workspace={workspace} project={project} state={state} now={now} />
      }
      end={tokens === undefined ? undefined : compactTokens(tokens)}
      menu={projectMenu(
        project,
        sections,
        workspace.conversations.filter((item) =>
          sections.some(({ id }) => id === item.sectionId),
        ).length,
        actions,
      )}
      onOpen={(behind) => actions.openProject(project, behind)}
      ahead={project.coordinator}
      aside={
        studio === undefined ? null : (
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Open ${project.name} with its studio`}
            onClick={(event) =>
              openStudioIn(studio, {
                behind: asksBehind(event),
                key: project.id,
              })
            }
            onAuxClick={(event) => {
              if (event.button === 1)
                openStudioIn(studio, { behind: true, key: project.id });
            }}
          >
            <LayoutGridIcon />
            Studio
          </Button>
        )
      }
    />
  );
}

/** What it asks, does now or last did, in one line. */
function Now({
  workspace,
  project,
  state,
  now,
}: {
  workspace: Workspace;
  project: Project;
  state: SpaceState;
  now: number;
}) {
  const said = spaceNow(workspace, project.id, state, now);
  const doing = useDoing(
    workspace,
    said?.kind === "works" ? said.id : undefined,
  );
  if (said === undefined) return null;
  const line = (
    <span
      className={cn(
        "truncate",
        said.kind === "works" && "shimmer shimmer-duration-2600",
        said.kind === "asks" && "text-info",
        said.kind === "failed" && "text-destructive",
      )}
    >
      {doing ?? said.text}
    </span>
  );
  return state.status === "new" && said.kind === "last" ? (
    <>
      <StatusIcon status="new" dot className="mr-1.5" />
      {line}
    </>
  ) : (
    line
  );
}

function TalkRow({
  talk,
  workspace,
  actions,
  now,
}: {
  talk: ConversationInfo;
  workspace: Workspace;
  actions: Actions;
  now: number;
}) {
  const state = markState(workspace, talk, actions.unread);
  return (
    <HomeRow
      icon={
        talk.agent === undefined ? (
          <MessageCircleIcon className="size-4 text-muted-foreground" />
        ) : (
          <AgentFace agent={{ name: talk.agent }} className="size-4" />
        )
      }
      name={talk.title}
      state={<RunStateDot state={state} />}
      end={ago(talk.updatedAt, now)}
      menu={conversationMenu(talk, workspace, actions)}
      onOpen={(behind) => actions.open(talk.id, behind)}
      ahead={talk.id}
      long
    />
  );
}

function HomeRow({
  icon,
  name,
  state,
  end,
  menu,
  onOpen,
  ahead,
  aside,
  long = false,
}: {
  icon: ReactNode;
  name: string;
  state: ReactNode;
  /** At the right: a number, or how long ago. */
  end: string | undefined;
  menu: Entry[];
  onOpen: (behind: boolean) => void;
  /** The conversation it opens, read while the pointer rests on it. */
  ahead: number | undefined;
  /** Takes the place of `end` while the row is pointed at, and stands before it on a touch screen. */
  aside?: ReactNode;
  /** The name takes the room, as the state is only a mark. */
  long?: boolean;
}) {
  const covered = aside !== undefined && aside !== null;
  return (
    <li>
      <WithContextMenu entries={menu}>
        <div className="group/row relative flex items-center rounded-xl hover:bg-foreground/5 has-[:focus-visible]:bg-foreground/5">
          <button
            type="button"
            onClick={(event) => onOpen(asksBehind(event))}
            onAuxClick={(event) => {
              if (event.button === 1) onOpen(true);
            }}
            {...(ahead === undefined ? {} : threadButton(ahead))}
            className={cn(
              "grid min-h-[50px] min-w-0 flex-1 items-center gap-x-4 rounded-xl px-3.5 text-left text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
              long
                ? "grid-cols-[1rem_minmax(0,1fr)_auto_3.5rem]"
                : // On a phone what it does stands under its name.
                  "grid-cols-[1rem_minmax(0,10rem)_minmax(0,1fr)_3.5rem] max-sm:grid-cols-[1rem_minmax(0,1fr)_3.5rem] max-sm:py-2",
            )}
          >
            {icon}
            <span className={cn("truncate", !long && "font-medium")}>
              {name}
            </span>
            <span
              className={cn(
                "flex min-w-0 items-center text-sm text-muted-foreground",
                !long && "max-sm:order-last max-sm:col-start-2",
              )}
            >
              {state}
            </span>
            <span
              className={cn(
                "text-right text-sm text-muted-foreground tabular-nums transition-opacity",
                covered &&
                  "pointer-fine:group-hover/row:opacity-0 pointer-fine:group-focus-within/row:opacity-0",
              )}
            >
              {end}
            </span>
          </button>
          {covered ? (
            <span className="absolute right-2.5 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:static pointer-coarse:pr-2.5 pointer-coarse:opacity-100">
              {aside}
            </span>
          ) : null}
        </div>
      </WithContextMenu>
    </li>
  );
}
