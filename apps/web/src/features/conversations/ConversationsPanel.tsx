// The secondary sidebar's threads. By default it shows one project at a time, chosen from its header: the project's
// coordinator first, then its threads grouped by urgency (Needs you, Running, Review, Done this week), each row's
// second line the one fact you would open it to learn. "No project" lists the chats outside every project the same
// way, and "All projects" shows every project's tree. Every row has the same menu twice: from its "…" button, and on
// right-click.
import type {
  ConversationInfo,
  Project,
  Section,
  Workspace,
} from "@workstation/protocol";
import {
  Collapsible,
  CollapsibleContent,
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Hint,
} from "@workstation/ui";
import {
  ArchiveIcon,
  ArrowUpDownIcon,
  BotIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  Columns2Icon,
  EllipsisIcon,
  EraserIcon,
  FolderPlusIcon,
  FolderTreeIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  ListFilterIcon,
  MessageCircleIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SquareKanbanIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { openProjectSettings } from "@/features/projects/open.ts";
import { ago } from "@/features/projects/ProjectBoard.tsx";
import {
  openProjectPage,
  useProjectPage,
} from "@/features/projects/project-page.ts";
import { openSide } from "@/features/split/split.ts";
import { ProjectDialog } from "./ProjectDialog.tsx";
import { ProjectIcon } from "./ProjectIcon.tsx";
import {
  closeProjects,
  setProjectOpen,
  useProjectOpen,
} from "./project-folds.ts";
import { failureText, RunStateIcon, RunStateTimer } from "./RunStateMark.tsx";
import {
  elapsed,
  markUnread,
  type RunState,
  runState,
  useUnread,
} from "./run-state.ts";
import {
  ConfirmDialog,
  type ConfirmSpec,
  deleteSpec,
  FormDialog,
  type FormSpec,
} from "./WorkspaceDialogs.tsx";
import { placeOf, workspaceApi } from "./workspace.ts";

type Actions = {
  /** Shows a conversation, in the main pane or, with `side`, beside it. */
  open: (id: number, side?: boolean) => void;
  /** Opens a project's coordinator conversation, making it the first time; with `side`, beside the main pane. */
  openCoordinator: (project: Project, side?: boolean) => void;
  /** In a section, or outside every project when undefined. */
  newConversation: (section: Section | undefined) => void;
  /** Opens the project dialog: a new project when undefined. */
  editProject: (project: Project | undefined) => void;
  form: (spec: FormSpec) => void;
  confirm: (spec: ConfirmSpec) => void;
  /** Conversations that finished while you looked elsewhere. */
  unread: ReadonlySet<number>;
};

/** One menu, drawn both as a dropdown and as a context menu. */
type Entry =
  | { kind: "label"; label: string }
  | { kind: "separator" }
  | {
      kind: "item";
      label: string;
      run: () => void;
      destructive?: boolean;
      icon?: ReactNode;
    }
  | {
      kind: "submenu";
      label: string;
      items: { key: string; label: string; run: () => void }[];
    };

export function ConversationsPanel({
  workspace: all,
  selectedId,
  showing,
  onSelect,
  onNew,
}: {
  machineName: string;
  workspace: Workspace | undefined;
  /** The conversation streamed now; undefined while a new one is open. */
  selectedId: number | undefined;
  /** The main area shows the conversation (not Preferences). */
  showing: boolean;
  onSelect: (id: number) => void;
  /** Opens a new conversation in a section, or outside every project. */
  onNew: (sectionId: string | undefined) => void;
}) {
  const [form, setForm] = useState<FormSpec>();
  const [projectDialog, setProjectDialog] = useState<{
    project: Project | undefined;
  }>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const unread = useUnread(
    all?.conversations,
    showing ? selectedId : undefined,
  );
  // The lists leave archived conversations out; each project, and Recents, keeps them under Archived.
  const workspace = useMemo(
    () =>
      all === undefined
        ? undefined
        : {
            ...all,
            conversations: all.conversations.filter(
              (item) => item.archived !== true,
            ),
          },
    [all],
  );
  const archived =
    all?.conversations.filter((item) => item.archived === true) ?? [];

  const actions: Actions = {
    open: (id, side) => (side === true ? openSide(id) : onSelect(id)),
    openCoordinator: (project, side) =>
      void workspaceApi.openProjectCoordinator(project.id).then((result) => {
        if (!("id" in result)) return;
        if (side === true) openSide(result.id);
        else onSelect(result.id);
      }),
    newConversation: (section) => onNew(section?.id),
    editProject: (project) => setProjectDialog({ project }),
    form: setForm,
    confirm: setConfirm,
    unread,
  };

  const newProject = () => setProjectDialog({ project: undefined });

  // "New conversation" goes where you are: the open conversation's section, else outside every project.
  // With none open, where the latest conversation was.
  const latest = workspace?.conversations
    .filter(
      (item) => item.sectionId !== undefined && item.workerOf === undefined,
    )
    .sort((x, y) => y.updatedAt - x.updatedAt)[0];
  const here =
    placeOf(workspace, selectedId).section ??
    workspace?.sections.find((item) => item.id === latest?.sectionId);
  const loose =
    workspace?.conversations
      .filter(
        (item) =>
          item.sectionId === undefined &&
          item.id !== workspace.coordinator &&
          item.workerOf === undefined &&
          item.pinned !== true,
      )
      .sort((a, b) => b.createdAt - a.createdAt) ?? [];
  // Conversations outside every project, with the coordinator's own workers. Its heading hides while there are none.
  const recents =
    workspace === undefined
      ? []
      : [
          ...loose,
          ...workspace.conversations.filter(
            (item) =>
              item.workerOf === workspace.coordinator && item.pinned !== true,
          ),
        ].sort((a, b) => b.createdAt - a.createdAt);

  const looseArchived =
    workspace === undefined
      ? []
      : archived.filter(
          (item) =>
            !workspace.projects.some((project) =>
              inProject(workspace, item, project),
            ),
        );

  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [recentsOpen, setRecentsOpen] = useState(true);
  // Newest project first by default.
  const [sort, setSort] = useState<ProjectSort>(() => {
    const stored = localStorage.getItem(SORT_KEY);
    return stored === "manual" || stored === "updated" ? stored : "created";
  });
  const chooseSort = (next: ProjectSort) => {
    setSort(next);
    localStorage.setItem(SORT_KEY, next);
  };
  // A project's last activity: its newest conversation.
  const touched = (project: Project) =>
    Math.max(
      0,
      ...(workspace?.conversations ?? [])
        .filter(
          (item) =>
            workspace?.sections.find((section) => section.id === item.sectionId)
              ?.projectId === project.id,
        )
        .map((item) => item.updatedAt),
    );
  // What the owner pinned, newest activity first; the coordinators have their own rows.
  const pinned =
    workspace?.conversations
      .filter(
        (item) => item.pinned === true && item.coordinatorOf === undefined,
      )
      .sort((a, b) => b.updatedAt - a.updatedAt) ?? [];
  const projects =
    sort === "manual"
      ? (workspace?.projects ?? [])
      : [...(workspace?.projects ?? [])].sort(
          sort === "created"
            ? (a, b) => b.createdAt - a.createdAt
            : (a, b) => touched(b) - touched(a),
        );

  const [focusStored, setFocusStored] = useState<string>(
    () => localStorage.getItem(FOCUS_KEY) ?? "",
  );
  const [search, setSearch] = useState("");
  const chooseFocus = (next: string) => {
    setFocusStored(next);
    localStorage.setItem(FOCUS_KEY, next);
  };
  const selectedProject = placeOf(workspace, selectedId).project?.id;
  const focus =
    focusStored === ALL ||
    focusStored === LOOSE ||
    workspace?.projects.some((item) => item.id === focusStored)
      ? focusStored
      : (selectedProject ?? workspace?.projects[0]?.id ?? ALL);
  // Opening a thread in another project (from Home, the palette or the Inbox) shows that project.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of the open thread's project moves the list
  useEffect(() => {
    if (
      selectedProject !== undefined &&
      focus !== ALL &&
      focus !== selectedProject
    )
      chooseFocus(selectedProject);
  }, [selectedProject]);
  if (focus !== ALL && workspace !== undefined)
    return (
      <div className="flex h-full flex-col">
        <h2 className="sr-only">Threads</h2>
        <ListHeader
          workspace={workspace}
          focus={focus}
          onFocus={chooseFocus}
          onNewProject={newProject}
          onNew={() =>
            actions.newConversation(
              focus === LOOSE
                ? undefined
                : workspace.sections.find((item) => item.projectId === focus),
            )
          }
          search={search}
          onSearch={setSearch}
        />
        <AthenaRow
          workspace={workspace}
          selected={showing && selectedId === workspace.coordinator}
          actions={actions}
        />
        <FocusedThreads
          workspace={workspace}
          focus={focus}
          search={search}
          archived={
            focus === LOOSE
              ? looseArchived
              : archived.filter((item) => {
                  const project = workspace.projects.find(
                    (entry) => entry.id === focus,
                  );
                  return (
                    project !== undefined && inProject(workspace, item, project)
                  );
                })
          }
          selectedId={showing ? selectedId : undefined}
          actions={actions}
        />
        <ProjectDialog
          open={projectDialog !== undefined}
          project={projectDialog?.project}
          onClose={() => setProjectDialog(undefined)}
        />
        <FormDialog spec={form} onClose={() => setForm(undefined)} />
        <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
      </div>
    );
  return (
    <div className="flex h-full flex-col">
      <h2 className="sr-only">Conversations</h2>
      {workspace === undefined ? null : (
        <ListHeader
          workspace={workspace}
          focus={focus}
          onFocus={chooseFocus}
          onNewProject={newProject}
          onNew={() => actions.newConversation(here)}
          search={undefined}
          onSearch={undefined}
        />
      )}
      {workspace === undefined ? null : (
        <AthenaRow
          workspace={workspace}
          selected={showing && selectedId === workspace.coordinator}
          actions={actions}
        />
      )}
      <nav
        aria-label="Projects and conversations"
        className="min-h-0 flex-1 overflow-y-auto pb-2"
      >
        {workspace === undefined || pinned.length === 0 ? null : (
          <>
            <GroupHeading
              title="Pinned"
              open={pinnedOpen}
              onToggle={() => setPinnedOpen(!pinnedOpen)}
            />
            {!pinnedOpen ? null : (
              <ConversationList
                conversations={pinned}
                showProject
                workspace={workspace}
                selectedId={showing ? selectedId : undefined}
                actions={actions}
              />
            )}
          </>
        )}
        <GroupHeading
          className={pinned.length === 0 ? undefined : "mt-3"}
          title="Projects"
          open={projectsOpen}
          onToggle={() => setProjectsOpen(!projectsOpen)}
          actions={
            <>
              <DropdownMenu>
                <Hint
                  label="Sort and collapse"
                  render={
                    <DropdownMenuTrigger
                      aria-label="Sort and collapse projects"
                      className="grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                    />
                  }
                >
                  <ListFilterIcon className="size-3.5" />
                </Hint>
                <DropdownMenuContent align="start" className="min-w-44">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Sort projects</DropdownMenuLabel>
                  </DropdownMenuGroup>
                  {SORTS.map(({ key, label, icon: Icon }) => (
                    <DropdownMenuItem key={key} onClick={() => chooseSort(key)}>
                      <Icon />
                      {label}
                      {sort === key ? <CheckIcon className="ml-auto" /> : null}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() =>
                      closeProjects(
                        workspace?.projects.map((item) => item.id) ?? [],
                      )
                    }
                  >
                    Collapse all projects
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Hint
                label="New project"
                render={
                  <button
                    type="button"
                    aria-label="New project"
                    onClick={newProject}
                    className="grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  />
                }
              >
                <PlusIcon className="size-3.5" />
              </Hint>
            </>
          }
        />
        {!projectsOpen ? null : (
          <>
            {workspace === undefined || workspace.projects.length > 0 ? null : (
              <Row
                icon={<FolderPlusIcon />}
                label="New project"
                muted
                onOpen={newProject}
              />
            )}
            {workspace === undefined
              ? null
              : projects.map((project) => (
                  <ProjectTree
                    key={project.id}
                    project={project}
                    workspace={workspace}
                    archived={archived.filter((item) =>
                      inProject(workspace, item, project),
                    )}
                    selectedId={showing ? selectedId : undefined}
                    actions={actions}
                  />
                ))}
          </>
        )}
        {workspace === undefined ||
        (recents.length === 0 && looseArchived.length === 0) ? null : (
          <>
            <GroupHeading
              title="Recents"
              open={recentsOpen}
              onToggle={() => setRecentsOpen(!recentsOpen)}
              className="mt-3"
            />
            {!recentsOpen ? null : (
              <>
                <ConversationList
                  conversations={recents}
                  workspace={workspace}
                  selectedId={showing ? selectedId : undefined}
                  actions={actions}
                />
                <ArchivedList
                  conversations={looseArchived}
                  workspace={workspace}
                  selectedId={showing ? selectedId : undefined}
                  actions={actions}
                  inset={12}
                />
              </>
            )}
          </>
        )}
      </nav>
      <ProjectDialog
        open={projectDialog !== undefined}
        project={projectDialog?.project}
        onClose={() => setProjectDialog(undefined)}
      />
      <FormDialog spec={form} onClose={() => setForm(undefined)} />
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(undefined)} />
    </div>
  );
}

/** Athena, above every project: a conversation like the others, opened from here, beside another or in place of it. */
function AthenaRow({
  workspace,
  selected,
  actions,
}: {
  workspace: Workspace;
  selected: boolean;
  actions: Actions;
}) {
  const profile = workspace.profile;
  return (
    <div className="pt-1 pb-1">
      <Row
        icon={
          <Avatar
            avatar={profile.avatar}
            color={profile.color}
            className="size-4"
          />
        }
        label={profile.name}
        strong
        selected={selected}
        onOpen={(event) => actions.open(workspace.coordinator, event.altKey)}
        contextOnly
        menu={[
          {
            kind: "item",
            label: "Open to the side",
            icon: <Columns2Icon />,
            run: () => actions.open(workspace.coordinator, true),
          },
        ]}
      />
    </div>
  );
}

const SORT_KEY = "workstation.projects.sort";
const FOCUS_KEY = "workstation.projects.focus";
/** The list's other two views: every project's tree, and the chats outside every project. */
const ALL = "all";
const LOOSE = "loose";

/** The list's one header: which project it shows (a menu of all of them), its board, a new thread, and a search. */
function ListHeader({
  workspace,
  focus,
  onFocus,
  onNew,
  onNewProject,
  search,
  onSearch,
}: {
  workspace: Workspace;
  focus: string;
  onFocus: (focus: string) => void;
  onNew: () => void;
  onNewProject: () => void;
  /** The search's text, or undefined where the list has none. */
  search: string | undefined;
  onSearch: ((text: string) => void) | undefined;
}) {
  const project = workspace.projects.find((item) => item.id === focus);
  const title =
    project?.name ?? (focus === LOOSE ? "No project" : "All projects");
  const button =
    "grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:size-4";
  return (
    <div className="flex shrink-0 flex-col gap-2 px-2 pt-2 pb-2">
      <div className="flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Showing ${title}. Choose a project`}
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-left text-sm font-semibold outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            {project === undefined ? (
              focus === LOOSE ? (
                <MessageCircleIcon className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <FolderTreeIcon className="size-4 shrink-0 text-muted-foreground" />
              )
            ) : (
              <span className="flex shrink-0 [&_svg]:size-4">
                <ProjectIcon icon={project.icon} color={project.color} />
              </span>
            )}
            <span className="min-w-0 truncate">{title}</span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Projects</DropdownMenuLabel>
            </DropdownMenuGroup>
            {workspace.projects.map((item) => (
              <DropdownMenuItem key={item.id} onClick={() => onFocus(item.id)}>
                <ProjectIcon icon={item.icon} color={item.color} />
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                {item.id === focus ? <CheckIcon /> : null}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onFocus(LOOSE)}>
              <MessageCircleIcon />
              <span className="flex-1">No project</span>
              {focus === LOOSE ? <CheckIcon /> : null}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onFocus(ALL)}>
              <FolderTreeIcon />
              <span className="flex-1">All projects</span>
              {focus === ALL ? <CheckIcon /> : null}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onNewProject}>
              <FolderPlusIcon />
              New project
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {project === undefined ? null : (
          <Hint
            label="Board"
            render={
              <button
                type="button"
                aria-label={`${project.name} board`}
                className={button}
                onClick={() => openProjectPage(project.id, "board")}
              />
            }
          >
            <SquareKanbanIcon />
          </Hint>
        )}
        <Hint
          label={
            focus === LOOSE || project === undefined ? "New chat" : "New thread"
          }
          render={
            <button
              type="button"
              aria-label={
                focus === LOOSE || project === undefined
                  ? "New chat"
                  : "New thread"
              }
              className={button}
              onClick={onNew}
            />
          }
        >
          <PlusIcon />
        </Hint>
      </div>
      {search === undefined || onSearch === undefined ? null : (
        <label className="flex h-8 items-center gap-2 rounded-md bg-sidebar-accent/70 px-2 text-sm text-muted-foreground focus-within:ring-2 focus-within:ring-sidebar-ring">
          <SearchIcon className="size-3.5 shrink-0" />
          <input
            type="search"
            value={search}
            placeholder="Search threads"
            aria-label="Search threads"
            onChange={(event) => onSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onSearch("");
            }}
            className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>
      )}
    </div>
  );
}

type Group = "needs" | "running" | "review" | "done" | "earlier";
const GROUP_TITLE: Record<Group, string> = {
  needs: "Needs you",
  running: "Running",
  review: "Review",
  done: "Done this week",
  earlier: "Earlier",
};
const WEEK = 7 * 24 * 60 * 60 * 1000;

function groupOf(state: RunState, updatedAt: number, now: number): Group {
  switch (state.kind) {
    case "waiting":
    case "failed":
      return "needs";
    case "working":
    case "parked":
      return "running";
    case "unread":
      return "review";
    default:
      return now - updatedAt < WEEK ? "done" : "earlier";
  }
}

/** One project's threads (or the loose chats), grouped by urgency, its coordinator first. */
function FocusedThreads({
  workspace,
  focus,
  search,
  archived,
  selectedId,
  actions,
}: {
  workspace: Workspace;
  focus: string;
  search: string;
  archived: ConversationInfo[];
  selectedId: number | undefined;
  actions: Actions;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const [earlierOpen, setEarlierOpen] = useState(false);
  const project = workspace.projects.find((item) => item.id === focus);
  const words = search.trim().toLowerCase();
  const threads = workspace.conversations.filter((item) => {
    if (item.coordinatorOf !== undefined || item.id === workspace.coordinator)
      return false;
    if (item.sideOf !== undefined) return false;
    if (words !== "" && !item.title.toLowerCase().includes(words)) return false;
    if (project !== undefined) return inProject(workspace, item, project);
    // Loose: outside every project, and the main coordinator's own workers.
    return (
      (item.sectionId === undefined && item.workerOf === undefined) ||
      item.workerOf === workspace.coordinator
    );
  });
  const groups: Record<Group, { info: ConversationInfo; state: RunState }[]> = {
    needs: [],
    running: [],
    review: [],
    done: [],
    earlier: [],
  };
  for (const info of threads) {
    const state = runState(info, actions.unread.has(info.id));
    groups[groupOf(state, info.updatedAt, now)].push({ info, state });
  }
  for (const list of Object.values(groups))
    list.sort((a, b) => b.info.updatedAt - a.info.updatedAt);
  const coordinatorSelected =
    project?.coordinator !== undefined && project.coordinator === selectedId;
  const empty = threads.length === 0;
  return (
    <nav
      aria-label={
        project === undefined ? "No project" : `${project.name} threads`
      }
      className="min-h-0 flex-1 overflow-y-auto pb-2"
    >
      {project === undefined ? null : (
        <Row
          icon={<BotIcon />}
          label="Coordinator"
          selected={coordinatorSelected}
          onOpen={(event) => actions.openCoordinator(project, event.altKey)}
          contextOnly
          menu={projectMenu(
            project,
            workspace.sections.filter((item) => item.projectId === project.id),
            threads.length,
            actions,
          )}
        />
      )}
      {empty ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">
          {words !== ""
            ? "No thread has that in its title."
            : project === undefined
              ? "No chats outside a project. A chat started from Home with No project lands here."
              : "No threads yet. Tell the coordinator what you need, or start one with +."}
        </p>
      ) : null}
      {(["needs", "running", "review", "done"] as const).map((group) =>
        groups[group].length === 0 ? null : (
          <section key={group} aria-label={GROUP_TITLE[group]} className="mt-3">
            <h3 className="px-4 pb-1 text-[11px] font-medium text-muted-foreground">
              {GROUP_TITLE[group]}
            </h3>
            <ul>
              {groups[group].map(({ info, state }) => (
                <li key={info.id}>
                  <ThreadRow
                    info={info}
                    state={state}
                    now={now}
                    workspace={workspace}
                    selected={info.id === selectedId}
                    actions={actions}
                  />
                </li>
              ))}
            </ul>
          </section>
        ),
      )}
      {groups.earlier.length === 0 ? null : (
        <section aria-label="Earlier" className="mt-3">
          <Row
            icon={<HistoryIcon />}
            label="Earlier"
            note={String(groups.earlier.length)}
            muted
            expanded={earlierOpen}
            onOpen={() => setEarlierOpen(!earlierOpen)}
          />
          {!earlierOpen ? null : (
            <ul>
              {groups.earlier.map(({ info, state }) => (
                <li key={info.id}>
                  <ThreadRow
                    info={info}
                    state={state}
                    now={now}
                    workspace={workspace}
                    selected={info.id === selectedId}
                    actions={actions}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <ArchivedList
        conversations={archived}
        workspace={workspace}
        selectedId={selectedId}
        actions={actions}
        inset={12}
      />
    </nav>
  );
}

/** The one fact you would open a thread to learn, for its second line. */
function factOf(
  info: ConversationInfo,
  state: RunState,
  now: number,
  workspace: Workspace,
): { text: string; tone?: "warning" | "danger" } | undefined {
  switch (state.kind) {
    case "waiting":
      return { text: `Asked ${ago(info.updatedAt, now)} ago`, tone: "warning" };
    case "parked":
      return { text: "Question parked" };
    case "failed":
      return { text: `Failed: ${failureText(state.reason)}`, tone: "danger" };
    case "working": {
      const who =
        info.agent ?? (info.workerOf === undefined ? undefined : "worker");
      const since =
        state.since === undefined ? undefined : elapsed(now - state.since);
      return {
        text: [
          who === undefined
            ? "Working"
            : `${who[0]?.toUpperCase()}${who.slice(1)}`,
          since,
        ]
          .filter(Boolean)
          .join(" · "),
      };
    }
    case "unread":
      return {
        text:
          info.workerOf === undefined
            ? `Finished ${ago(info.updatedAt, now)} ago`
            : `Started by ${info.workerOf === workspace.coordinator ? workspace.profile.name : "the coordinator"}`,
      };
    default:
      return undefined;
  }
}

/** A thread's row: its mark, title and one fact; a done one has its age at the right. */
function ThreadRow({
  info,
  state,
  now,
  workspace,
  selected,
  actions,
}: {
  info: ConversationInfo;
  state: RunState;
  now: number;
  workspace: Workspace;
  selected: boolean;
  actions: Actions;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const fact = factOf(info, state, now, workspace);
  const menu = conversationMenu(info, workspace, actions, selected);
  const idle = state.kind === "idle";
  const body = (
    <div
      className={cn(
        "group/row relative mx-1.5 my-0.5 flex items-start rounded-lg hover:bg-sidebar-accent",
        (selected || menuOpen) && "bg-sidebar-accent",
      )}
    >
      <button
        type="button"
        aria-current={selected ? "page" : undefined}
        onClick={(event) => actions.open(info.id, event.altKey)}
        className="flex min-w-0 flex-1 items-start gap-2 rounded-lg py-1.5 pr-8 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <span className="mt-0.5 flex">
          <RunStateIcon state={state} stopped={info.stopped === true} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={cn(
              "truncate text-sm",
              state.kind === "unread" || state.kind === "waiting"
                ? "font-semibold"
                : idle && !selected
                  ? "text-foreground/85"
                  : "",
            )}
          >
            {info.title}
          </span>
          {fact === undefined ? null : (
            <span
              className={cn(
                "truncate text-xs",
                fact.tone === "warning"
                  ? "text-warning"
                  : fact.tone === "danger"
                    ? "text-destructive"
                    : "text-muted-foreground",
              )}
            >
              {fact.text}
            </span>
          )}
        </span>
        {idle ? (
          <span className="mt-0.5 shrink-0 text-xs text-muted-foreground tabular-nums group-hover/row:invisible">
            {ago(info.updatedAt, now)}
          </span>
        ) : null}
      </button>
      <DropdownMenu onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          aria-label={`${info.title} options`}
          className="absolute top-1 right-0.5 grid size-7 place-items-center rounded-md text-muted-foreground opacity-0 outline-none transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-popup-open:opacity-100 pointer-coarse:opacity-100"
        >
          <EllipsisIcon className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-44">
          <DropdownEntries entries={menu} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
  return (
    <ContextMenu onOpenChange={setMenuOpen}>
      <ContextMenuTrigger render={<div />}>{body}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        <ContextEntries entries={menu} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

type ProjectSort = "created" | "updated" | "manual";

const SORTS: {
  key: ProjectSort;
  label: string;
  icon: typeof HistoryIcon;
}[] = [
  { key: "created", label: "Date created", icon: CalendarPlusIcon },
  { key: "updated", label: "Last updated", icon: HistoryIcon },
  { key: "manual", label: "Manual order", icon: ArrowUpDownIcon },
];

/** A group's heading: a collapsible title, with its small actions showing on hover. */
function GroupHeading({
  title,
  open,
  onToggle,
  actions,
  className,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "group/heading mx-1.5 flex h-7 items-center rounded-lg pr-1 pl-1.5",
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-w-0 flex-1 items-center gap-1 self-stretch rounded-md pl-1.5 text-left text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <span>{title}</span>
        <ChevronRightIcon
          className={cn(
            "size-3 shrink-0 opacity-0 transition-[transform,opacity] group-hover/heading:opacity-100 group-focus-within/heading:opacity-100 pointer-coarse:opacity-100",
            open && "rotate-90",
          )}
        />
      </button>
      {actions === undefined ? null : (
        <div className="flex items-center opacity-0 group-hover/heading:opacity-100 group-focus-within/heading:opacity-100 pointer-coarse:opacity-100">
          {actions}
        </div>
      )}
    </div>
  );
}

function projectMenu(
  project: Project,
  sections: Section[],
  count: number,
  actions: Actions,
): Entry[] {
  const first = sections[0];
  return [
    { kind: "label", label: project.name },
    {
      kind: "item",
      label: "Open to the side",
      icon: <Columns2Icon />,
      run: () => actions.openCoordinator(project, true),
    },
    {
      kind: "item",
      label: "Overview",
      icon: <LayoutDashboardIcon />,
      run: () => openProjectPage(project.id, "overview"),
    },
    {
      kind: "item",
      label: "Board",
      icon: <SquareKanbanIcon />,
      run: () => openProjectPage(project.id, "board"),
    },
    { kind: "separator" },
    ...(first === undefined
      ? []
      : [
          {
            kind: "item" as const,
            label: "New conversation",
            icon: <SquarePenIcon />,
            run: () => actions.newConversation(first),
          },
        ]),
    {
      kind: "item",
      label: "New section",
      icon: <FolderPlusIcon />,
      run: () =>
        actions.form({
          title: "New section",
          submit: "Create",
          fields: [{ id: "name", label: "Name", value: "" }],
          run: (values) =>
            workspaceApi.createSection(project.id, values.name ?? ""),
        }),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "Project settings",
      icon: <SettingsIcon />,
      run: () => openProjectSettings(project.id),
    },
    // What cannot be undone comes last, together.
    { kind: "separator" },
    ...(project.coordinator === undefined
      ? []
      : [
          {
            kind: "item" as const,
            label: "Clear coordinator",
            icon: <EraserIcon />,
            destructive: true,
            run: () =>
              actions.confirm({
                title: `Clear the ${project.name} coordinator?`,
                description:
                  "It starts again with nothing, and its workers leave the list.",
                confirm: "Clear",
                run: () => workspaceApi.clearProjectCoordinator(project.id),
              }),
          },
        ]),
    {
      kind: "item",
      label: "Delete project",
      icon: <Trash2Icon />,
      destructive: true,
      run: () =>
        actions.confirm({
          title: `Delete ${project.name}?`,
          description: `${count === 1 ? "Its conversation goes" : `Its ${count} conversations go`} too. Files stay.`,
          confirm: "Delete",
          run: () => workspaceApi.deleteProject(project.id),
        }),
    },
  ];
}

/** How many conversations a project or section lists before Show more. */
const SHORT_LIST = 4;

function ProjectTree({
  project,
  workspace,
  archived,
  selectedId,
  actions,
}: {
  project: Project;
  workspace: Workspace;
  /** Its archived conversations, listed under Archived at its end. */
  archived: ConversationInfo[];
  selectedId: number | undefined;
  actions: Actions;
}) {
  // Kept across visits; only the arrow and "Collapse all projects" change it, never opening the coordinator or the dashboard.
  const open = useProjectOpen(project.id);
  const setOpen = (next: boolean) => setProjectOpen(project.id, next);
  const sections = workspace.sections.filter(
    (section) => section.projectId === project.id,
  );
  const first = sections[0];
  // Where a conversation is listed: its own section, or for a worker of the coordinator outside this project's
  // sections, the first one.
  const homeOf = (item: ConversationInfo) =>
    item.workerOf !== undefined &&
    !sections.some((section) => section.id === item.sectionId)
      ? first?.id
      : item.sectionId;
  // The coordinator's workers sit in the same list as the owner's own conversations, ordered and limited the same way.
  const inSection = (section: Section) =>
    workspace.conversations
      // The project's coordinator is the project row itself, never a row of the list.
      .filter(
        (item) =>
          item.coordinatorOf === undefined &&
          item.pinned !== true &&
          (item.workerOf === undefined ||
            (project.coordinator !== undefined &&
              item.workerOf === project.coordinator)) &&
          homeOf(item) === section.id,
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  const count = sections.reduce(
    (total, section) => total + inSection(section).length,
    0,
  );
  const page = useProjectPage();
  // The row is the project's coordinator: selected while that conversation is on screen, not under a project page.
  const coordinatorSelected =
    page === undefined &&
    project.coordinator !== undefined &&
    project.coordinator === selectedId;
  const dashboardOpen = page?.projectId === project.id;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Row
        inset={12}
        // On hover the project's icon gives way to the arrow that opens and closes its list.
        icon={
          <span className="flex transition-opacity duration-(--motion-duration) group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 pointer-coarse:opacity-0">
            <ProjectIcon icon={project.icon} color={project.color} />
          </span>
        }
        leading={
          <Hint
            label={open ? "Collapse" : "Expand"}
            render={
              <button
                type="button"
                aria-label={`${open ? "Collapse" : "Expand"} ${project.name}`}
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="absolute inset-y-0 left-1.5 z-10 my-auto grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 outline-none transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:bg-sidebar-accent-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring pointer-coarse:opacity-100"
              />
            }
          >
            <ChevronRightIcon
              className={cn(
                "size-4 transition-transform duration-(--motion-duration)",
                open && "rotate-90",
              )}
            />
          </Hint>
        }
        label={project.name}
        title={`Open the ${project.name} coordinator\n${project.folders.join("\n")}`}
        strong
        selected={coordinatorSelected}
        // Opens the project's coordinator, making it the first time.
        onOpen={(event) => actions.openCoordinator(project, event.altKey)}
        contextOnly
        menu={projectMenu(project, sections, count, actions)}
        aside={
          <Hint
            label="Dashboard"
            render={
              <button
                type="button"
                aria-label={`Open the ${project.name} dashboard`}
                aria-current={dashboardOpen ? "page" : undefined}
                onClick={() => openProjectPage(project.id, "overview")}
                className={cn(
                  "grid size-6 place-items-center rounded-md outline-none hover:bg-sidebar-accent-foreground/10 focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                  // Shown on hover only, unless the dashboard is open: one icon per project row was clutter.
                  dashboardOpen
                    ? "bg-sidebar-accent-foreground/10 text-foreground"
                    : "text-muted-foreground opacity-0 transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-100",
                )}
              />
            }
          >
            <LayoutDashboardIcon className="size-4" />
          </Hint>
        }
      />
      <CollapsibleContent>
        <div className="pb-1">
          {count > 0 || first === undefined ? null : (
            <Row
              inset={NAME_X}
              icon={<SquarePenIcon />}
              label="New conversation"
              muted
              onOpen={() => actions.newConversation(first)}
            />
          )}
          {sections.length === 1 && first !== undefined ? (
            <ConversationList
              conversations={inSection(first)}
              workspace={workspace}
              selectedId={selectedId}
              actions={actions}
              inset={NAME_X}
              limit={SHORT_LIST}
            />
          ) : (
            sections.map((section) => (
              <SectionTree
                key={section.id}
                section={section}
                workspace={workspace}
                conversations={inSection(section)}
                selectedId={selectedId}
                actions={actions}
              />
            ))
          )}
          <ArchivedList
            conversations={archived}
            workspace={workspace}
            selectedId={selectedId}
            actions={actions}
            inset={NAME_X}
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function SectionTree({
  section,
  workspace,
  conversations,
  selectedId,
  actions,
}: {
  section: Section;
  workspace: Workspace;
  conversations: ConversationInfo[];
  selectedId: number | undefined;
  actions: Actions;
}) {
  const menu: Entry[] = [
    { kind: "label", label: section.name },
    {
      kind: "item",
      label: "New conversation",
      run: () => actions.newConversation(section),
    },
    {
      kind: "item",
      label: "Edit section",
      run: () =>
        actions.form({
          title: "Edit section",
          submit: "Save",
          fields: [
            { id: "name", label: "Name", value: section.name },
            {
              id: "instructions",
              label: "Instructions",
              value: section.instructions ?? "",
              multiline: true,
              optional: true,
            },
          ],
          run: (values) =>
            workspaceApi.updateSection(section.id, {
              ...(values.name === undefined ? {} : { name: values.name }),
              instructions: values.instructions ?? "",
            }),
        }),
    },
    { kind: "separator" },
    {
      kind: "item",
      label: "Delete section",
      destructive: true,
      run: () =>
        actions.confirm({
          title: `Delete ${section.name}?`,
          description: `${conversations.length === 1 ? "Its conversation goes" : `Its ${conversations.length} conversations go`} too.`,
          confirm: "Delete",
          run: () => workspaceApi.deleteSection(section.id),
        }),
    },
  ];
  return (
    <div className="pt-1">
      <Row
        inset={NAME_X}
        label={section.name}
        heading
        menuLabel={`${section.name} options`}
        menu={menu}
      />
      <ConversationList
        conversations={conversations}
        workspace={workspace}
        selectedId={selectedId}
        actions={actions}
        inset={NAME_X}
        limit={SHORT_LIST}
      />
    </div>
  );
}

/**
 * Where a project's conversations start, in pixels: exactly the project's name, so each one's first letter sits right
 * under the project's (its icon starts 12 in, is 16 wide and 8 apart from the name). The workers a coordinator started
 * are in the same list, at the same place.
 */
const NAME_X = 36;
/** A conversation's status icon and the gap after it: the icon sits under the project's, its title under the name. */
const ICON_STEP = 24;

/**
 * A conversation row's status, only while it asks for your eye: its icon before the title while it works, waits on
 * you, failed, or finished unseen (then also bold), and a timer at the right end while it works. A row that is done
 * has no icon and a dim title, so the list stays calm.
 */
function markOf(
  conversation: ConversationInfo,
  unread: ReadonlySet<number>,
): { icon?: ReactNode; trailing?: ReactNode; tone?: "new" | "quiet" } {
  const state = runState(conversation, unread.has(conversation.id));
  if (state.kind === "idle") return { tone: "quiet" };
  return {
    icon: <RunStateIcon state={state} />,
    ...(state.kind === "working" && state.since !== undefined
      ? { trailing: <RunStateTimer state={state} /> }
      : {}),
    ...(state.kind === "unread" ? { tone: "new" as const } : {}),
  };
}

function ConversationList({
  conversations,
  workspace,
  selectedId,
  actions,
  inset = 12,
  showProject = false,
  limit,
}: {
  conversations: ConversationInfo[];
  workspace: Workspace;
  /** Name each conversation's project after its title, for a list that mixes projects. */
  showProject?: boolean;
  selectedId: number | undefined;
  actions: Actions;
  /** Pixels before each title; a conversation has no icon, so this is where its text starts. */
  inset?: number;
  /** Show only this many, newest first, with Show more for the rest; the open conversation always shows. */
  limit?: number;
}) {
  const [all, setAll] = useState(false);
  if (conversations.length === 0) return null;
  const extra = limit === undefined ? 0 : conversations.length - limit;
  const shown =
    all || limit === undefined || extra <= 0
      ? conversations
      : conversations.filter(
          (item, index) => index < limit || item.id === selectedId,
        );
  return (
    <ul>
      {shown.map((conversation) => {
        const mark = markOf(conversation, actions.unread);
        return (
          <li key={conversation.id}>
            <Row
              inset={
                mark.icon === undefined
                  ? inset
                  : Math.max(12, inset - ICON_STEP)
              }
              label={conversation.title}
              {...(showProject
                ? { note: projectName(workspace, conversation) }
                : {})}
              selected={conversation.id === selectedId}
              {...mark}
              onOpen={(event) => actions.open(conversation.id, event.altKey)}
              menuLabel={`${conversation.title} options`}
              menu={conversationMenu(
                conversation,
                workspace,
                actions,
                conversation.id === selectedId,
              )}
            />
          </li>
        );
      })}
      {extra <= 0 ? null : (
        <li>
          {/* A quiet link, not another row: smaller muted text, no row background, the text brightens on hover. */}
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            style={{ paddingLeft: inset }}
            className="mx-1.5 flex h-6 items-center text-xs text-muted-foreground outline-none transition-colors duration-(--motion-duration) hover:text-foreground hover:underline underline-offset-2 focus-visible:text-foreground focus-visible:underline"
          >
            {all ? "Show less" : `Show ${extra} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

/** Whether a conversation belongs to a project: in one of its sections, or a worker of its coordinator. */
function inProject(
  workspace: Workspace,
  conversation: ConversationInfo,
  project: Project,
): boolean {
  if (
    project.coordinator !== undefined &&
    conversation.workerOf === project.coordinator
  )
    return true;
  return workspace.sections.some(
    (section) =>
      section.id === conversation.sectionId && section.projectId === project.id,
  );
}

/** A closed "Archived" row at the end of a list that opens to the archived conversations, each with Restore. */
function ArchivedList({
  conversations,
  workspace,
  selectedId,
  actions,
  inset,
}: {
  conversations: ConversationInfo[];
  workspace: Workspace;
  selectedId: number | undefined;
  actions: Actions;
  inset: number;
}) {
  const [open, setOpen] = useState(false);
  if (conversations.length === 0) return null;
  return (
    <>
      <Row
        inset={Math.max(12, inset - ICON_STEP)}
        icon={<ArchiveIcon />}
        label="Archived"
        note={String(conversations.length)}
        muted
        expanded={open}
        onOpen={() => setOpen(!open)}
      />
      {!open ? null : (
        <ConversationList
          conversations={[...conversations].sort(
            (a, b) => b.updatedAt - a.updatedAt,
          )}
          workspace={workspace}
          selectedId={selectedId}
          actions={actions}
          inset={inset}
        />
      )}
    </>
  );
}

function projectName(
  workspace: Workspace,
  conversation: ConversationInfo,
): string | undefined {
  const section = workspace.sections.find(
    (item) => item.id === conversation.sectionId,
  );
  return workspace.projects.find((item) => item.id === section?.projectId)
    ?.name;
}

function conversationMenu(
  conversation: ConversationInfo,
  workspace: Workspace,
  actions: Actions,
  /** It is the one on screen, which reads as read whatever is marked. */
  selected: boolean,
): Entry[] {
  const isUnread = actions.unread.has(conversation.id);
  const archived = conversation.archived === true;
  // Every other place: each project's sections (named by the project alone when it has one), and no project.
  const places = workspace.sections
    .filter((section) => section.id !== conversation.sectionId)
    .map((section) => {
      const project = workspace.projects.find(
        (item) => item.id === section.projectId,
      );
      const single =
        workspace.sections.filter(
          (item) => item.projectId === section.projectId,
        ).length === 1;
      return {
        id: section.id as string | null,
        label: single
          ? (project?.name ?? section.name)
          : `${project?.name ?? ""} › ${section.name}`,
      };
    });
  if (conversation.sectionId !== undefined)
    places.push({ id: null, label: "No project" });
  return [
    {
      kind: "item",
      label: "Open to the side",
      run: () => actions.open(conversation.id, true),
    },
    ...(selected && !isUnread
      ? []
      : [
          {
            kind: "item" as const,
            label: isUnread ? "Mark as read" : "Mark as unread",
            run: () => markUnread(conversation.id, !isUnread),
          },
        ]),
    {
      kind: "item",
      label: conversation.pinned === true ? "Unpin" : "Pin",
      run: () =>
        void workspaceApi.updateConversation(conversation.id, {
          pinned: conversation.pinned !== true,
        }),
    },
    {
      kind: "item",
      label: "Rename",
      run: () =>
        actions.form({
          title: "Rename",
          submit: "Save",
          fields: [{ id: "title", label: "Name", value: conversation.title }],
          run: (values) =>
            workspaceApi.updateConversation(conversation.id, {
              title: values.title ?? "",
            }),
        }),
    },
    ...(places.length === 0
      ? []
      : [
          {
            kind: "submenu" as const,
            label: "Move to",
            items: places.map((place) => ({
              key: place.id ?? "none",
              label: place.label,
              run: () =>
                void workspaceApi.updateConversation(conversation.id, {
                  sectionId: place.id,
                }),
            })),
          },
        ]),
    {
      kind: "submenu",
      label: "Tool steps per answer",
      items: [null, 0, 10, 25, 50, 100, 250].map((turns) => ({
        key: String(turns),
        label: `${(conversation.maxTurns ?? null) === turns ? "✓ " : ""}${
          turns === null
            ? "As in Preferences"
            : turns === 0
              ? "No limit"
              : turns
        }`,
        run: () =>
          void workspaceApi.setRun(conversation.id, { maxTurns: turns }),
      })),
    },
    {
      kind: "submenu",
      label: "Summarize when full",
      items: [null, true, false].map((choice) => ({
        key: String(choice),
        label: `${(conversation.autoCompaction ?? null) === choice ? "✓ " : ""}${
          choice === null ? "As in Preferences" : choice ? "On" : "Off"
        }`,
        run: () =>
          void workspaceApi.setRun(conversation.id, {
            autoCompaction: choice,
          }),
      })),
    },
    { kind: "separator" },
    // Restore any time; archive only once it has stopped answering. A coordinator has no menu of this kind.
    ...(archived || !conversation.busy
      ? [
          {
            kind: "item" as const,
            label: archived ? "Restore" : "Archive",
            run: () =>
              void workspaceApi.updateConversation(conversation.id, {
                archived: !archived,
              }),
          },
        ]
      : []),
    {
      kind: "item",
      label: "Delete",
      destructive: true,
      run: () => actions.confirm(deleteSpec(conversation)),
    },
  ];
}

type TriggerProps = {
  className: string;
  style?: { paddingLeft: number };
  onClick?: (event: MouseEvent) => void;
  title?: string;
  "aria-current"?: "page";
  "aria-expanded"?: boolean;
  children: ReactNode;
};

/**
 * One row of the list. Its "…" button sits inside it, the row's own height, and appears on hover, on focus, while its
 * menu is open, and always on touch screens. Right-click opens the same menu.
 */
function Row({
  leading,
  inset = 12,
  icon,
  label,
  title,
  selected = false,
  strong = false,
  expanded,
  heading = false,
  muted = false,
  tone,
  trailing,
  note,
  onOpen,
  add,
  menu,
  menuLabel,
  contextOnly = false,
  aside,
  render,
}: {
  /** A control drawn before the row's main button, such as a project's expand arrow. */
  leading?: ReactNode;
  /** Pixels between the row's left edge (or its leading control) and its first icon or text. */
  inset?: number;
  icon?: ReactNode;
  label: string;
  title?: string;
  selected?: boolean;
  /** A project's row. */
  strong?: boolean;
  /** Set on a row that opens and closes something: whether it is open. */
  expanded?: boolean;
  /** A section's heading, smaller and not clickable. */
  heading?: boolean;
  /** An action rather than an item, such as "New conversation". */
  muted?: boolean;
  /** A conversation's weight: bold for a result not yet opened, dim once it is done. */
  tone?: "new" | "quiet";
  trailing?: ReactNode;
  /** Quiet text after the label, such as the project a pinned conversation belongs to. */
  note?: string;
  /** A click on the row; Alt+click on a conversation's row opens it to the side. */
  onOpen?: (event: MouseEvent) => void;
  /** A small button shown on hover, before the menu: what it does and its action. */
  add?: { label: string; run: () => void };
  menu?: Entry[];
  menuLabel?: string;
  /** The menu opens by right-click only: no "…" button on the row. */
  contextOnly?: boolean;
  /** A control at the row's right end, its own click target apart from the row's. */
  aside?: ReactNode;
  /** Draws the row's main control itself, such as a collapsible's trigger. */
  render?: (props: TriggerProps) => ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const inner: TriggerProps = {
    className: cn(
      "flex min-w-0 flex-1 items-center gap-2 self-stretch text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
      aside !== undefined
        ? "pr-9"
        : menu === undefined || contextOnly
          ? "pr-2"
          : add === undefined
            ? // A mark at the right end gives way to the "…" button on hover, so it may sit at the edge.
              trailing === undefined
              ? "pr-8"
              : "pr-2"
            : "pr-14",
      heading
        ? "cursor-default text-xs font-medium text-muted-foreground"
        : "text-sm",
      strong && "font-medium",
      muted && "text-muted-foreground",
      tone === "new" && "font-semibold",
      tone === "quiet" && !selected && "text-muted-foreground",
    ),
    style: { paddingLeft: inset },
    ...(onOpen === undefined ? {} : { onClick: onOpen }),
    ...(title === undefined ? {} : { title }),
    ...(selected ? { "aria-current": "page" as const } : {}),
    ...(expanded === undefined ? {} : { "aria-expanded": expanded }),
    children: (
      <>
        {icon === undefined ? null : (
          <span
            className={cn(
              "flex items-center gap-1 [&_svg:not([class*='size-'])]:size-4",
              selected ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {note === undefined ? null : (
          <span className="max-w-[40%] shrink-0 truncate text-xs font-normal text-muted-foreground/70">
            {note}
          </span>
        )}
        {trailing === undefined ? null : (
          <span className="flex min-w-5 justify-end text-xs font-normal text-muted-foreground tabular-nums group-hover/row:invisible group-has-data-popup-open/row:invisible">
            {trailing}
          </span>
        )}
      </>
    ),
  };
  const body = (
    <div
      className={cn(
        "group/row relative mx-1.5 my-0.5 flex items-center rounded-lg",
        heading ? "h-7" : "h-8",
        !heading && "hover:bg-sidebar-accent",
        (selected || menuOpen) && !heading && "bg-sidebar-accent",
        selected && "font-medium text-sidebar-accent-foreground",
      )}
    >
      {leading}
      {render !== undefined ? (
        render(inner)
      ) : heading ? (
        <span className={inner.className} style={inner.style}>
          {inner.children}
        </span>
      ) : (
        <button type="button" {...inner} />
      )}
      {aside === undefined ? null : (
        <span className="absolute inset-y-0 right-1 flex items-center">
          {aside}
        </span>
      )}
      {add === undefined || contextOnly ? null : (
        <Hint
          label={add.label}
          render={
            <button
              type="button"
              aria-label={add.label}
              onClick={add.run}
              className="absolute inset-y-0 right-7 grid w-6 place-items-center bg-transparent text-muted-foreground opacity-0 outline-none transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring pointer-coarse:opacity-100"
            />
          }
        >
          <SquarePenIcon className="size-3.5" />
        </Hint>
      )}
      {menu === undefined || contextOnly ? null : (
        <DropdownMenu onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            aria-label={menuLabel}
            className="absolute inset-y-0 right-0 grid w-7 place-items-center rounded-r-md bg-transparent text-muted-foreground opacity-0 outline-none transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-popup-open:opacity-100 pointer-coarse:opacity-100"
          >
            <EllipsisIcon className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-44">
            <DropdownEntries entries={menu} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
  if (menu === undefined) return body;
  return (
    <ContextMenu onOpenChange={setMenuOpen}>
      <ContextMenuTrigger render={<div />}>{body}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        <ContextEntries entries={menu} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function DropdownEntries({ entries }: { entries: Entry[] }) {
  return entries.map((entry, index) => {
    const key = `${entry.kind}-${index}`;
    switch (entry.kind) {
      case "label":
        // Base UI needs a group around a group label, or opening the menu throws.
        return (
          <DropdownMenuGroup key={key}>
            <DropdownMenuLabel>{entry.label}</DropdownMenuLabel>
          </DropdownMenuGroup>
        );
      case "separator":
        return <DropdownMenuSeparator key={key} />;
      case "item":
        return (
          <DropdownMenuItem
            key={key}
            onClick={entry.run}
            {...(entry.destructive ? { variant: "destructive" as const } : {})}
          >
            {entry.icon}
            {entry.label}
          </DropdownMenuItem>
        );
      default:
        return (
          <DropdownMenuSub key={key}>
            <DropdownMenuSubTrigger>{entry.label}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {entry.items.map((item) => (
                <DropdownMenuItem key={item.key} onClick={item.run}>
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        );
    }
  });
}

function ContextEntries({ entries }: { entries: Entry[] }) {
  return entries.map((entry, index) => {
    const key = `${entry.kind}-${index}`;
    switch (entry.kind) {
      case "label":
        return (
          <ContextMenuGroup key={key}>
            <ContextMenuLabel>{entry.label}</ContextMenuLabel>
          </ContextMenuGroup>
        );
      case "separator":
        return <ContextMenuSeparator key={key} />;
      case "item":
        return (
          <ContextMenuItem
            key={key}
            onClick={entry.run}
            {...(entry.destructive ? { variant: "destructive" as const } : {})}
          >
            {entry.icon}
            {entry.label}
          </ContextMenuItem>
        );
      default:
        return (
          <ContextMenuSub key={key}>
            <ContextMenuSubTrigger>{entry.label}</ContextMenuSubTrigger>
            <ContextMenuSubContent>
              {entry.items.map((item) => (
                <ContextMenuItem key={item.key} onClick={item.run}>
                  {item.label}
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        );
    }
  });
}
