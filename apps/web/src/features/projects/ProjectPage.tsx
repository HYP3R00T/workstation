// A project's page in the main area, with two tabs. Overview says what is happening: what runs and waits on you now,
// the latest results, the repository and the schedules coming up. Board lays every conversation out by state.
import type {
  Page,
  ProjectRepositories,
  RepositorySummary,
  Schedule,
  Workspace,
} from "@workstation/protocol";
import { Button, EmptyState, PageHeader, PageShell } from "@workstation/ui";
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
import { type Board, boardOf, lastAnswer } from "./board.ts";
import { openProjectSettings } from "./open.ts";
import { ago, BoardCard, ProjectBoard } from "./ProjectBoard.tsx";
import { openProjectPage, type ProjectTab } from "./project-page.ts";

function useNow(interval: number): number {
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
      <PageShell width="wide" header={<PageHeader title="Project" />}>
        <p className="text-sm text-muted-foreground">This project is gone.</p>
      </PageShell>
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
    <PageShell
      width="wide"
      header={
        <PageHeader
          icon={<ProjectIcon icon={project.icon} color={project.color} />}
          title={project.name}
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
      }
    >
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
    </PageShell>
  );
}

function Block({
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
  const active = [...board.waiting, ...board.working];
  const attention = board.failed.length + board.new.length;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
      <Block
        title="Now"
        description="What is running, and what waits on you."
        aside={
          attention === 0 ? null : (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => openProjectPage(projectId, "board")}
            >
              {attention} need a look
            </Button>
          )
        }
      >
        {active.length === 0 ? (
          <EmptyState
            size="tile"
            icon={<CircleCheckIcon />}
            title="All quiet"
            description="Nothing is running and nothing waits on you."
          />
        ) : (
          <ul className="flex flex-col gap-1.5">
            {active.map((card) => (
              <li key={card.conversation.id}>
                <BoardCard
                  card={card}
                  now={now}
                  onOpen={() => onOpen(card.conversation.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </Block>
      <RecentResults
        workspace={workspace}
        projectId={projectId}
        now={now}
        onOpen={onOpen}
        onNew={onNew}
      />
      <Repositories projectId={projectId} now={now} />
      <ComingUp workspace={workspace} projectId={projectId} now={now} />
    </div>
  );
}

const RESULTS = 5;

/** The newest finished conversations of a project, each with the start of its last answer. */
function RecentResults({
  workspace,
  projectId,
  now,
  onOpen,
  onNew,
}: {
  workspace: Workspace;
  projectId: string;
  now: number;
  onOpen: (id: number) => void;
  onNew: (() => void) | undefined;
}) {
  const sections = new Set(
    workspace.sections
      .filter((section) => section.projectId === projectId)
      .map((section) => section.id),
  );
  const recent = workspace.conversations
    .filter(
      (item) =>
        item.sectionId !== undefined &&
        sections.has(item.sectionId) &&
        !item.busy &&
        item.coordinatorOf === undefined,
    )
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, RESULTS);
  const key = recent.map((item) => `${item.id}:${item.updatedAt}`).join(",");
  const [answers, setAnswers] = useState<Map<number, string>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: key stands for the conversations and their last change
  useEffect(() => {
    let current = true;
    void Promise.all(
      recent.map(async (item) => {
        const response = await fetch(
          `/api/conversations/${item.id}/messages?limit=8`,
        ).catch(() => undefined);
        if (response === undefined || !response.ok) return undefined;
        const page = (await response.json()) as Page;
        return [item.id, lastAnswer(page.items)] as const;
      }),
    ).then((found) => {
      if (!current) return;
      setAnswers(
        new Map(
          found.flatMap((entry) =>
            entry === undefined || entry[1] === undefined
              ? []
              : [[entry[0], entry[1]]],
          ),
        ),
      );
    });
    return () => {
      current = false;
    };
  }, [key]);
  return (
    <Block
      title="Recent results"
      description="The latest conversations to finish, with the start of their answer."
    >
      {recent.length === 0 ? (
        <EmptyState
          size="tile"
          icon={<MessageSquareIcon />}
          title="No results yet"
          description="Conversations that finish show here, with the start of their answer."
          action={
            onNew === undefined ? undefined : (
              <Button variant="secondary" size="sm" onClick={onNew}>
                <SquarePenIcon />
                New conversation
              </Button>
            )
          }
        />
      ) : (
        <ul className="flex flex-col gap-1.5">
          {recent.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onOpen(item.id)}
                className="flex w-full flex-col gap-1 rounded-lg bg-background/70 px-3 py-2 text-left text-sm outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {item.title}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {ago(item.updatedAt, now)}
                  </span>
                </span>
                <span className="line-clamp-2 text-xs text-muted-foreground">
                  {item.failure !== undefined
                    ? "Stopped without an answer."
                    : (answers.get(item.id) ?? "…")}
                </span>
              </button>
            </li>
          ))}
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
        <EmptyState
          size="tile"
          icon={<GitBranchIcon />}
          title="No repository"
          description="None of this project's folders is a git repository."
        />
      ) : (
        found.map((repository) => (
          <div key={repository.folder} className="flex flex-col gap-2">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="flex items-center gap-1.5 font-medium">
                <GitBranchIcon className="size-4 text-muted-foreground" />
                {repository.branch ?? "Detached"}
              </span>
              {repository.ahead === 0 ? null : (
                <span
                  className="flex items-center gap-0.5 text-xs text-muted-foreground"
                  title={`${repository.ahead} commits not pushed`}
                >
                  <ArrowUpIcon className="size-3" />
                  {repository.ahead}
                </span>
              )}
              {repository.behind === 0 ? null : (
                <span
                  className="flex items-center gap-0.5 text-xs text-muted-foreground"
                  title={`${repository.behind} commits to pull`}
                >
                  <ArrowDownIcon className="size-3" />
                  {repository.behind}
                </span>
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
        <EmptyState
          size="tile"
          icon={<ClockIcon />}
          title="Nothing scheduled"
          description="Schedules that send work to this project show here."
        />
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
