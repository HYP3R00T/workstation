// A project's page in the main area, with two tabs. Overview says what is happening: a count for each state, what
// needs you, the latest results, the repository and the schedules coming up. Board lays every conversation out by state.
import type {
  ProjectRepositories,
  RepositorySummary,
  Schedule,
  Workspace,
} from "@workstation/protocol";
import {
  Button,
  cn,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Hint,
  PageHeader,
  STATUS,
  type Status,
  StatusIcon,
} from "@workstation/ui";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BotIcon,
  CircleCheckIcon,
  ClockIcon,
  GitBranchIcon,
  LayoutDashboardIcon,
  MessageSquareIcon,
  SettingsIcon,
  SquareKanbanIcon,
  SquarePenIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { useUnreadSet } from "@/features/conversations/run-state.ts";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { nextText } from "@/features/schedules/form.ts";
import { useSchedules } from "@/features/schedules/use-schedules.ts";
import { type Board, boardOf, COLUMNS } from "./board.ts";
import { openProjectSettings } from "./open.ts";
import { ago, BoardCard, ProjectBoard, usePreviews } from "./ProjectBoard.tsx";
import { openProjectPage, type ProjectTab } from "./project-page.ts";

export function useNow(interval: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}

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
  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <PageHeader
        trail={[
          <>
            <ProjectIcon icon={project.icon} color={project.color} />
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
                  New conversation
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
                Coordinator
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openProjectSettings(projectId)}
              >
                <SettingsIcon />
                Settings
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
                  {item.label}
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

export function Block({
  title,
  description,
  aside,
  children,
}: {
  title: string;
  description: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-3 rounded-xl bg-muted/40 p-4"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium">{title}</h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Overview({
  workspace,
  projectId,
  board,
  now,
  onOpen,
  onNew,
}: {
  workspace: Workspace;
  projectId: string;
  board: Board;
  now: number;
  onOpen: (id: number) => void;
  onNew: (() => void) | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <StatusNote
        status={
          workspace.projects.find((item) => item.id === projectId)?.status
        }
        now={now}
      />
      <Counts projectId={projectId} board={board} />
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <NeedsYou board={board} now={now} onOpen={onOpen} />
        <LatestResults board={board} now={now} onOpen={onOpen} onNew={onNew} />
        <Repositories projectId={projectId} now={now} />
        <ComingUp workspace={workspace} projectId={projectId} now={now} />
      </div>
    </div>
  );
}

/** The coordinator's note of where the project stands, rewritten as work finishes. */
function StatusNote({
  status,
  now,
}: {
  status: { text: string; at: number } | undefined;
  now: number;
}) {
  return (
    <Block
      title="Status"
      description="The coordinator's note of what is done, in progress and blocked."
      aside={
        status === undefined ? undefined : (
          <span className="shrink-0 text-xs text-muted-foreground">
            {ago(status.at, now)}
          </span>
        )
      }
    >
      {status === undefined ? (
        <p className="text-sm text-muted-foreground">
          Nothing yet. The coordinator writes it as its workers finish.
        </p>
      ) : (
        <p className="text-sm whitespace-pre-wrap break-words">{status.text}</p>
      )}
    </Block>
  );
}

/** One tile for each state that may want a look, in its colour; each opens the Board. */
function Counts({ projectId, board }: { projectId: string; board: Board }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {COLUMNS.filter((column) => column.id !== "done").map((column) => {
        const count = board[column.id].length;
        return (
          <button
            key={column.id}
            type="button"
            onClick={() => openProjectPage(projectId, "board")}
            aria-label={`${count} ${column.title}. Open the Board.`}
            className={cn(
              "flex flex-col gap-2 rounded-xl px-4 py-3 text-left outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring",
              count === 0 ? "bg-muted/40" : STATUS[column.status].tint,
            )}
          >
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              <StatusIcon
                status={column.status}
                label={column.title}
                className={count === 0 ? "animate-none opacity-50" : undefined}
              />
              {column.title}
            </span>
            <span
              className={cn(
                "text-2xl font-semibold tabular-nums",
                count === 0
                  ? "text-muted-foreground"
                  : STATUS[column.status].text,
              )}
            >
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** What waits on you: questions to answer and failures to retry. */
export function NeedsYou({
  board,
  now,
  onOpen,
}: {
  board: Board;
  now: number;
  onOpen: (id: number) => void;
}) {
  const cards = [...board.waiting, ...board.failed];
  const previews = usePreviews(board.waiting);
  return (
    <Block
      title="Needs you"
      description="Questions to answer and work that failed."
    >
      {cards.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <CircleCheckIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing needs you</EmptyTitle>
            <EmptyDescription>
              No questions are waiting and nothing failed.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {cards.map((card) => (
            <li key={card.conversation.id}>
              <BoardCard
                card={card}
                now={now}
                preview={previews.get(card.conversation.id)}
                onOpen={() => onOpen(card.conversation.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

const RESULTS = 5;

/** The newest finished conversations, unread first in green, each with the start of its last answer. */
export function LatestResults({
  board,
  now,
  onOpen,
  onNew,
}: {
  board: Board;
  now: number;
  onOpen: (id: number) => void;
  onNew: (() => void) | undefined;
}) {
  const recent = [...board.new, ...board.done]
    .filter((card) => card.conversation.coordinatorOf === undefined)
    .sort((a, b) => b.conversation.updatedAt - a.conversation.updatedAt)
    .slice(0, RESULTS);
  const answers = usePreviews(recent);
  return (
    <Block
      title="Latest results"
      description="The latest conversations to finish, with the start of their answer."
    >
      {recent.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <MessageSquareIcon />
            </EmptyMedia>
            <EmptyTitle>No results yet</EmptyTitle>
            <EmptyDescription>
              Conversations that finish show here, with the start of their
              answer.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {onNew === undefined ? undefined : (
              <Button variant="secondary" size="sm" onClick={onNew}>
                <SquarePenIcon />
                New conversation
              </Button>
            )}
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {recent.map((card) => {
            const item = card.conversation;
            const status: Status =
              card.state.kind === "unread"
                ? "new"
                : card.stopped
                  ? "stopped"
                  : "done";
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onOpen(item.id)}
                  className="flex w-full items-start gap-2.5 rounded-lg bg-background/70 px-3 py-2 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <StatusIcon
                    status={status}
                    label={STATUS[status].label}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-start gap-2">
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate",
                          status === "new" ? "font-semibold" : "font-medium",
                        )}
                      >
                        {item.title}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {ago(item.updatedAt, now)}
                      </span>
                    </span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {card.stopped
                        ? "Stopped without an answer."
                        : (answers.get(item.id) ?? "…")}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Block>
  );
}

function Repositories({ projectId, now }: { projectId: string; now: number }) {
  const [found, setFound] = useState<RepositorySummary[]>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let current = true;
    const read = () =>
      void fetch(`/api/projects/${projectId}/repositories`)
        .then(async (response) => {
          if (!response.ok) throw new Error(String(response.status));
          return (await response.json()) as ProjectRepositories;
        })
        .then((body) => {
          if (!current) return;
          setFound(body.repositories);
          setProblem(undefined);
        })
        .catch(() => {
          if (current) setProblem("Core could not read the repositories.");
        });
    read();
    const timer = setInterval(read, 30_000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [projectId]);
  return (
    <Block
      title="Repository"
      description="The branch, what is not committed yet, and the latest commits."
    >
      {problem !== undefined ? (
        <p className="text-sm text-destructive">{problem}</p>
      ) : found === undefined ? (
        <p className="text-sm text-muted-foreground">Reading…</p>
      ) : found.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <GitBranchIcon />
            </EmptyMedia>
            <EmptyTitle>No repository</EmptyTitle>
            <EmptyDescription>
              None of this project's folders is a git repository.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        found.map((repository) => (
          <div key={repository.folder} className="flex flex-col gap-2">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="flex items-center gap-1.5 font-medium">
                <GitBranchIcon className="size-4 text-muted-foreground" />
                {repository.branch ?? "Detached"}
              </span>
              {repository.ahead === 0 ? null : (
                <Hint
                  label={`${repository.ahead} commits not pushed`}
                  render={
                    <span className="flex items-center gap-0.5 text-xs text-muted-foreground" />
                  }
                >
                  <ArrowUpIcon className="size-3" />
                  {repository.ahead}
                </Hint>
              )}
              {repository.behind === 0 ? null : (
                <Hint
                  label={`${repository.behind} commits to pull`}
                  render={
                    <span className="flex items-center gap-0.5 text-xs text-muted-foreground" />
                  }
                >
                  <ArrowDownIcon className="size-3" />
                  {repository.behind}
                </Hint>
              )}
              <span className="text-xs text-muted-foreground">
                {repository.changes === 0
                  ? "Nothing uncommitted"
                  : `${repository.changes} ${repository.changes === 1 ? "file" : "files"} uncommitted`}
              </span>
              {found.length === 1 ? null : (
                <span className="truncate text-xs text-muted-foreground">
                  {repository.folder}
                </span>
              )}
            </p>
            <ul className="flex flex-col gap-1">
              {repository.commits.map((commit) => (
                <li
                  key={commit.hash}
                  className="flex items-baseline gap-2 text-xs"
                >
                  <code className="shrink-0 text-muted-foreground">
                    {commit.hash}
                  </code>
                  <span className="min-w-0 flex-1 truncate">
                    {commit.subject}
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {ago(commit.at, now)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </Block>
  );
}

/** Whether a schedule sends to this project: to one of its conversations, or a new one in one of its sections. */
function inProject(
  schedule: Schedule,
  workspace: Workspace,
  sections: ReadonlySet<string>,
): boolean {
  if (schedule.where.kind === "fresh")
    return (
      schedule.where.sectionId !== undefined &&
      sections.has(schedule.where.sectionId)
    );
  const id = schedule.where.conversationId;
  const sectionId = workspace.conversations.find(
    (item) => item.id === id,
  )?.sectionId;
  return sectionId !== undefined && sections.has(sectionId);
}

function ComingUp({
  workspace,
  projectId,
  now,
}: {
  workspace: Workspace;
  projectId: string;
  now: number;
}) {
  const store = useSchedules();
  const sections = new Set(
    workspace.sections
      .filter((section) => section.projectId === projectId)
      .map((section) => section.id),
  );
  const mine = (store.schedules ?? [])
    .filter((schedule) => inProject(schedule, workspace, sections))
    .sort(
      (a, b) =>
        (a.nextAt ?? Number.POSITIVE_INFINITY) -
        (b.nextAt ?? Number.POSITIVE_INFINITY),
    );
  return (
    <Block
      title="Coming up"
      description="Schedules that send work to this project."
    >
      {store.schedules === undefined ? (
        <p className="text-sm text-muted-foreground">Reading…</p>
      ) : mine.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <ClockIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing scheduled</EmptyTitle>
            <EmptyDescription>
              Schedules that send work to this project show here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-1">
          {mine.map((schedule) => (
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
    </Block>
  );
}
