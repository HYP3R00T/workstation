// Under Athena on Home: every project with what goes on in it, when it was last used and its studio, then
// Athena's specialists and the conversations outside every project.
import type {
  ConversationInfo,
  Project,
  Workspace,
} from "@workstation/protocol";
import { Button, IconButton, StatusIcon } from "@workstation/ui";
import {
  LayoutGridIcon,
  MessageCircleIcon,
  PlusIcon,
  SquarePenIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { AgentFace } from "@/components/faces/AgentFace.tsx";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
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
import { RunStateIcon } from "@/features/conversation/conversation-list/RunStateMark.tsx";
import { ago } from "@/lib/ago.ts";
import { useNow } from "@/lib/use-now.ts";
import { runState } from "@/state/conversations/run-state.ts";
import { threadButton } from "@/state/conversations/threads-ahead.ts";
import { asksBehind, openStudioIn } from "@/state/window/tabs.ts";
import {
  type SpaceState,
  spaceState,
  spaceWords,
} from "@/state/workspace/space-state.ts";

/** How many conversations without a project it names at first. */
const MOST = 5;

export function Projects({ workspace }: { workspace: Workspace }) {
  const { actions, dialogs } = useListActions();
  const now = useNow(30_000);
  const [all, setAll] = useState(false);
  const projects = workspace.projects
    .map((project) => ({
      project,
      state: spaceState(workspace, project.id, actions.unread),
    }))
    .sort((a, b) => (b.state.usedAt ?? 0) - (a.state.usedAt ?? 0));
  const loose = looseTalks(workspace)
    .filter((item) => item.archived !== true && item.sideOf === undefined)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const specialists = team(workspace);
  const shown = all ? loose : loose.slice(0, MOST);
  return (
    <div className="mx-auto w-full max-w-3xl px-5 pb-8">
      <div className="mb-2 flex min-h-8 items-center justify-between pl-3">
        <h2 className="text-base font-semibold">Projects</h2>
        <Button
          variant="outline"
          size="sm"
          className="bg-background/80 dark:bg-background/80"
          onClick={() => actions.editProject(undefined)}
        >
          <PlusIcon />
          New project
        </Button>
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
          />
        ))}
      </ul>
      {specialists.length === 0 ? null : (
        <>
          <h2 className="mt-5 mb-1 flex min-h-8 items-center pl-3 text-sm font-medium text-muted-foreground">
            Team
          </h2>
          <ul>
            {specialists.map((item) => (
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
        <div className="mt-5 mb-1 flex min-h-8 items-center justify-between pl-3">
          <h2 className="text-sm font-medium text-muted-foreground">
            No project
          </h2>
          <IconButton
            label="New conversation"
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

function ProjectRow({
  project,
  state,
  workspace,
  actions,
  now,
}: {
  project: Project;
  state: SpaceState;
  workspace: Workspace;
  actions: Actions;
  now: number;
}) {
  const { studio } = project;
  const words = spaceWords(state);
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
        words === undefined || state.status === undefined ? null : (
          <>
            <StatusIcon status={state.status} dot />
            <span className="truncate">{words}</span>
          </>
        )
      }
      at={state.usedAt === undefined ? undefined : ago(state.usedAt, now)}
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
            variant="outline"
            size="sm"
            className="bg-background/80 dark:bg-background/80"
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
  const state = runState(talk, actions.unread.has(talk.id));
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
      state={
        state.kind === "idle" ? null : <RunStateIcon state={state} named />
      }
      at={ago(talk.updatedAt, now)}
      menu={conversationMenu(talk, workspace, actions, false)}
      onOpen={(behind) => actions.open(talk.id, behind)}
      ahead={talk.id}
    />
  );
}

function HomeRow({
  icon,
  name,
  state,
  at,
  menu,
  onOpen,
  ahead,
  aside,
}: {
  icon: ReactNode;
  name: string;
  state: ReactNode;
  at: string | undefined;
  menu: Entry[];
  onOpen: (behind: boolean) => void;
  /** The conversation it opens, read while the pointer rests on it. */
  ahead: number | undefined;
  aside?: ReactNode;
}) {
  return (
    <li>
      <WithContextMenu entries={menu}>
        <div className="flex items-center gap-2 rounded-lg pr-2 hover:bg-foreground/6 has-[:focus-visible]:bg-foreground/6">
          <button
            type="button"
            onClick={(event) => onOpen(asksBehind(event))}
            onAuxClick={(event) => {
              if (event.button === 1) onOpen(true);
            }}
            {...(ahead === undefined ? {} : threadButton(ahead))}
            className="grid min-h-11 min-w-0 flex-1 grid-cols-[1rem_minmax(0,1fr)_minmax(0,auto)_2.5rem] items-center gap-3 rounded-lg px-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {icon}
            <span className="truncate font-medium">{name}</span>
            <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              {state}
            </span>
            <span className="text-right text-xs text-muted-foreground tabular-nums">
              {at}
            </span>
          </button>
          <span className="flex w-22 shrink-0 justify-end max-sm:empty:hidden">
            {aside}
          </span>
        </div>
      </WithContextMenu>
    </li>
  );
}
