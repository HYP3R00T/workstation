// A thread's toolbox, in the right panel: a toolbox, not a dashboard. "Open" lists what sits beside the work (its files,
// its changes, git, a terminal, its processes, its sub-agents, its setup), each row saying what is inside before you
// click; a row opens its view in the same panel, with a way back. "Start" makes a side chat or a fork in one click.
import type {
  Item,
  Project,
  ProjectRepositories,
  RepositorySummary,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { cn } from "@workstation/ui";
import {
  ActivityIcon,
  BotIcon,
  ChevronLeftIcon,
  FileDiffIcon,
  FolderIcon,
  GitBranchIcon,
  GitForkIcon,
  LayoutGridIcon,
  MessagesSquareIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  SquareTerminalIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { type Shell, useShell } from "@/app/shell.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { runState, useUnreadSet } from "@/features/conversations/run-state.ts";
import { placeOf } from "@/features/conversations/workspace.ts";
import {
  closeFile,
  FileViewer,
  useViewedFile,
} from "@/features/files/viewer.tsx";
import { Notes } from "@/features/memory/Notes.tsx";
import { openProjectSettings } from "@/features/projects/open.ts";
import { SetupPanel, type SetupTarget } from "@/features/setup/SetupPanel.tsx";
import { useStudios } from "@/features/studios/runtime.ts";
import { toggleTerminal, useTerminalOpen } from "@/features/terminal/panel.ts";
import { createStore } from "@/lib/store.ts";
import { AgentsTab } from "./AgentsTab.tsx";
import { OutputsTab } from "./OutputsTab.tsx";
import { outputsOf } from "./outputs.ts";
import { SourcesTab } from "./SourcesTab.tsx";
import { sourcesOf } from "./sources.ts";

type View = "files" | "review" | "git" | "agents" | "setup";

const viewStore = createStore<View | undefined>(undefined);

/** Opens the toolbox beside the thread at view `view` (a file to read, a sub-agent's transcript). */
export function openToolbox(shell: Shell, view: View): void {
  viewStore.set(view);
  if (!shell.isOpen("right")) shell.toggle("right");
}

export function Toolbox({
  conversationId,
  workspace,
  items,
  setup,
  usage,
  onSideChat,
  onFork,
}: {
  conversationId: number | undefined;
  workspace: Workspace | undefined;
  items: readonly Item[];
  setup: SetupTarget;
  usage: UsageSummary | undefined;
  onSideChat: (() => void) | undefined;
  onFork: (() => void) | undefined;
}) {
  const shell = useShell();
  const view = viewStore.use();
  const setView = viewStore.set;
  const viewed = useViewedFile();
  const file =
    viewed !== undefined && viewed.conversationId === conversationId
      ? viewed
      : undefined;
  const terminalOpen = useTerminalOpen();
  const place = placeOf(workspace, conversationId);
  const project = place.project;
  const repository = useRepository(project?.id);
  // A new thread starts on the toolbox.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the thread is the reason
  useEffect(() => viewStore.set(undefined), [conversationId]);
  const outputs = outputsOf(items);
  const sources = sourcesOf(items);
  const workers =
    workspace?.conversations.filter(
      (item) =>
        item.workerOf === conversationId || item.delegatedBy === conversationId,
    ) ?? [];
  const running = workers.filter((item) => item.busy).length;
  const tasks =
    workspace?.tasks?.filter((task) => task.conversationId === conversationId)
      .length ?? 0;
  const close = (
    <button
      type="button"
      aria-label="Close the toolbox"
      title="Close"
      onClick={() => shell.close("right")}
      className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
    >
      <XIcon />
    </button>
  );
  if (place.conversation?.coordinatorOf !== undefined && project !== undefined)
    return (
      <CoordinatorPanel
        workspace={workspace}
        project={project}
        repository={repository}
        close={close}
      />
    );
  if (view !== undefined && conversationId !== undefined)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex h-11 shrink-0 items-center gap-1 px-2">
          <button
            type="button"
            aria-label="Back to the toolbox"
            title="Back"
            onClick={() => setView(undefined)}
            className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
          >
            <ChevronLeftIcon />
          </button>
          <h2 className="flex-1 text-sm font-medium">{TITLES[view]}</h2>
          {close}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {view === "files" && file !== undefined ? (
            <FileViewer
              conversationId={conversationId}
              path={file.path}
              onBack={closeFile}
            />
          ) : view === "files" ? (
            <div className="flex flex-col gap-6">
              <OutputsTab conversationId={conversationId} items={items} />
              <SourcesTab conversationId={conversationId} items={items} />
              {outputs.length + sources.length === 0 ? (
                <Quiet>No files yet. Files it writes or reads show here.</Quiet>
              ) : null}
            </div>
          ) : view === "review" ? (
            outputs.length === 0 ? (
              <Quiet>Nothing changed yet. Files it writes show here.</Quiet>
            ) : (
              <OutputsTab conversationId={conversationId} items={items} />
            )
          ) : view === "git" ? (
            <GitView repository={repository} />
          ) : view === "agents" ? (
            <AgentsTab
              key={conversationId}
              conversationId={conversationId}
              workspace={workspace}
              onFocus={() => {}}
            />
          ) : (
            <div className="-mx-3">
              <SetupPanel target={setup} workspace={workspace} usage={usage} />
            </div>
          )}
        </div>
      </div>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-11 shrink-0 items-center px-3">
        <h2 className="flex-1 text-xs font-medium text-muted-foreground">
          Open
        </h2>
        {close}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <ul className="flex flex-col">
          <Tool
            icon={<FolderIcon />}
            title="Files"
            fact={[
              project?.name,
              outputs.length === 0 ? undefined : `${outputs.length} changed`,
              sources.length === 0 ? undefined : `${sources.length} read`,
            ]}
            onClick={() => setView("files")}
          />
          <Tool
            icon={<FileDiffIcon />}
            title="Review"
            fact={[
              outputs.length === 0
                ? "nothing changed"
                : `${outputs.length} file${outputs.length === 1 ? "" : "s"}`,
            ]}
            onClick={() => setView("review")}
          />
          {repository === undefined ? null : (
            <Tool
              icon={<GitBranchIcon />}
              title="Git"
              fact={[
                repository.branch ?? "detached",
                repository.ahead === 0
                  ? undefined
                  : `${repository.ahead} ahead`,
                repository.changes === 0
                  ? "clean"
                  : `${repository.changes} changed`,
              ]}
              onClick={() => setView("git")}
            />
          )}
          <Tool
            icon={<SquareTerminalIcon />}
            title="Terminal"
            fact={[
              terminalOpen ? "open below" : (project?.folders[0] ?? "home"),
            ]}
            active={terminalOpen}
            onClick={() => toggleTerminal()}
          />
          <Tool
            icon={<ActivityIcon />}
            title="Processes"
            fact={[tasks === 0 ? "none running" : `${tasks} in this thread`]}
            onClick={() => shell.selectActivity("activity")}
          />
          <Tool
            icon={<BotIcon />}
            title="Sub-agents"
            fact={[
              workers.length === 0
                ? "none yet"
                : running > 0
                  ? `${running} running`
                  : `${workers.length} done`,
            ]}
            onClick={() => setView("agents")}
          />
          <Tool
            icon={<SlidersHorizontalIcon />}
            title="Setup"
            fact={["context, tools and instructions"]}
            onClick={() => setView("setup")}
          />
        </ul>
        {onSideChat === undefined && onFork === undefined ? null : (
          <>
            <h2 className="px-1 pt-4 pb-2 text-xs font-medium text-muted-foreground">
              Start
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {onSideChat === undefined ? null : (
                <StartCard
                  icon={<MessagesSquareIcon />}
                  title="Side chat"
                  fact="Throwaway, same files"
                  onClick={onSideChat}
                />
              )}
              {onFork === undefined ? null : (
                <StartCard
                  icon={<GitForkIcon />}
                  title="Fork"
                  fact="Copy to a new thread"
                  onClick={onFork}
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const TITLES: Record<View, string> = {
  files: "Files",
  review: "Review",
  git: "Git",
  agents: "Sub-agents",
  setup: "Setup",
};

function Quiet({ children }: { children: ReactNode }) {
  return (
    <p className="py-6 text-center text-xs text-muted-foreground">{children}</p>
  );
}

function Tool({
  icon,
  title,
  fact,
  active = false,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  fact: (string | undefined)[];
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3 rounded-lg px-1.5 py-1.5 text-left outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4",
            active && "bg-foreground/15 text-foreground",
          )}
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm">{title}</span>
          <span className="truncate text-xs text-muted-foreground">
            {fact.filter((part) => part !== undefined).join(" · ")}
          </span>
        </span>
      </button>
    </li>
  );
}

function StartCard({
  icon,
  title,
  fact,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  fact: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-start gap-1 rounded-lg bg-muted/60 p-3 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:text-muted-foreground"
    >
      {icon}
      <span className="text-sm font-medium">{title}</span>
      <span className="text-xs text-muted-foreground">{fact}</span>
    </button>
  );
}

/** The project's first repository: its branch, how far ahead, and what is uncommitted. */
function useRepository(projectId: string | undefined) {
  const [repository, setRepository] = useState<RepositorySummary>();
  useEffect(() => {
    setRepository(undefined);
    if (projectId === undefined) return;
    let live = true;
    void fetch(`/api/projects/${projectId}/repositories`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ProjectRepositories | undefined) => {
        if (live) setRepository(body?.repositories[0]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [projectId]);
  return repository;
}

function GitView({
  repository,
}: {
  repository: RepositorySummary | undefined;
}) {
  if (repository === undefined) return <Quiet>Not a git repository.</Quiet>;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-xs text-muted-foreground">
        {repository.branch ?? "detached"}
        {repository.upstream === undefined ? "" : ` → ${repository.upstream}`} ·{" "}
        {repository.ahead} ahead · {repository.behind} behind ·{" "}
        {repository.changes === 0
          ? "nothing uncommitted"
          : `${repository.changes} uncommitted`}
      </p>
      <ul className="flex flex-col gap-1">
        {repository.commits.map((commit) => (
          <li key={commit.hash} className="flex items-baseline gap-2 text-xs">
            <code className="shrink-0 text-muted-foreground">
              {commit.hash.slice(0, 7)}
            </code>
            <span className="min-w-0 flex-1 truncate">{commit.subject}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Beside a project's coordinator: the project, what it is told, its threads by state, and its studios. */
function CoordinatorPanel({
  workspace,
  project,
  repository,
  close,
}: {
  workspace: Workspace | undefined;
  project: Project;
  repository: RepositorySummary | undefined;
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
      <header className="flex h-11 shrink-0 items-center px-3">
        <h2 className="flex-1 text-xs font-medium text-muted-foreground">
          Project
        </h2>
        {close}
      </header>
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
              <Chip>
                <GitBranchIcon className="size-3" />
                {repository.branch ?? "detached"}
              </Chip>
              {repository.ahead === 0 ? null : (
                <Chip>{repository.ahead} ahead</Chip>
              )}
              <Chip
                className={
                  repository.changes === 0
                    ? "bg-success/12 text-success"
                    : "bg-warning/12 text-warning"
                }
              >
                {repository.changes === 0
                  ? "clean"
                  : `${repository.changes} changed`}
              </Chip>
            </span>
          )}
        </button>
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs text-muted-foreground">
            What the coordinator is told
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
            What the coordinator remembers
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

function Chip({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

function Count({
  value,
  label,
  className,
  onClick,
}: {
  value: number;
  label: string;
  className: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start rounded-lg px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
        value === 0 ? "bg-muted/60 text-muted-foreground" : className,
      )}
    >
      <span className="text-lg font-semibold tabular-nums">{value}</span>
      <span className="text-xs">{label}</span>
    </button>
  );
}
