// The secondary sidebar's conversations: each project with its sections and their conversations, then conversations
// outside every project. (The coordinator opens from the rail, not this list.) A project with one section lists its conversations
// directly. Every row has the same menu twice: from its "…" button, and on right-click.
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
} from "@workstation/ui";
import {
  ArchiveIcon,
  ArrowUpDownIcon,
  BotIcon,
  CalendarPlusIcon,
  CheckIcon,
  ChevronRightIcon,
  EllipsisIcon,
  EraserIcon,
  FolderPlusIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  ListFilterIcon,
  PlusIcon,
  SettingsIcon,
  SquareKanbanIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { openProjectSettings } from "@/features/projects/open.ts";
import {
  openProjectPage,
  useProjectPage,
} from "@/features/projects/project-page.ts";
import { ProjectDialog } from "./ProjectDialog.tsx";
import { ProjectIcon } from "./ProjectIcon.tsx";
import { RunStateIcon, RunStateTimer } from "./RunStateMark.tsx";
import { markUnread, runState, useUnread } from "./run-state.ts";
import {
  ConfirmDialog,
  type ConfirmSpec,
  FormDialog,
  type FormSpec,
} from "./WorkspaceDialogs.tsx";
import { placeOf, workspaceApi } from "./workspace.ts";

type Actions = {
  open: (id: number) => void;
  /** Opens a project's coordinator conversation, making it the first time. */
  openCoordinator: (project: Project) => void;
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
    open: onSelect,
    openCoordinator: (project) =>
      void workspaceApi.openProjectCoordinator(project.id).then((result) => {
        if ("id" in result) onSelect(result.id);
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
  const [collapseAll, setCollapseAll] = useState(0);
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

  return (
    <div className="flex h-full flex-col">
      <h2 className="sr-only">Conversations</h2>
      <div className="flex shrink-0 flex-col pt-2 pb-1">
        <Row
          icon={<SquarePenIcon />}
          label="New chat"
          onOpen={() => actions.newConversation(here)}
        />
        <Row
          icon={<FolderPlusIcon />}
          label="New project"
          onOpen={newProject}
        />
      </div>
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
                <DropdownMenuTrigger
                  aria-label="Sort and collapse projects"
                  title="Sort and collapse"
                  className="grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                  <ListFilterIcon className="size-3.5" />
                </DropdownMenuTrigger>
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
                    onClick={() => setCollapseAll((count) => count + 1)}
                  >
                    Collapse all projects
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                type="button"
                aria-label="New project"
                title="New project"
                onClick={newProject}
                className="grid size-6 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                <PlusIcon className="size-3.5" />
              </button>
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
                    collapseSignal={collapseAll}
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

const SORT_KEY = "workstation.projects.sort";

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

function ProjectTree({
  project,
  workspace,
  archived,
  selectedId,
  actions,
  collapseSignal,
}: {
  project: Project;
  workspace: Workspace;
  /** Its archived conversations, listed under Archived at its end. */
  archived: ConversationInfo[];
  selectedId: number | undefined;
  actions: Actions;
  /** Each change closes the project, for "Collapse all projects". */
  collapseSignal: number;
}) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (collapseSignal > 0) setOpen(false);
  }, [collapseSignal]);
  const sections = workspace.sections.filter(
    (section) => section.projectId === project.id,
  );
  const inSection = (section: Section) =>
    workspace.conversations
      // The project's coordinator is the project row itself, never a row of the list.
      .filter(
        (item) =>
          item.sectionId === section.id &&
          item.coordinatorOf === undefined &&
          item.workerOf === undefined &&
          item.pinned !== true,
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  const count = sections.reduce(
    (total, section) => total + inSection(section).length,
    0,
  );
  const first = sections[0];
  const workers = workspace.conversations
    .filter(
      (item) =>
        project.coordinator !== undefined &&
        item.workerOf === project.coordinator &&
        item.pinned !== true,
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  const coordinatorSelected =
    project.coordinator !== undefined && project.coordinator === selectedId;
  const page = useProjectPage();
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
          <button
            type="button"
            aria-label={`${open ? "Collapse" : "Expand"} ${project.name}`}
            title={open ? "Collapse" : "Expand"}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="absolute inset-y-0 left-1.5 z-10 my-auto grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 outline-none transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:bg-sidebar-accent-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring pointer-coarse:opacity-100"
          >
            <ChevronRightIcon
              className={cn(
                "size-4 transition-transform duration-(--motion-duration)",
                open && "rotate-90",
              )}
            />
          </button>
        }
        label={project.name}
        title={`${project.name}\n${project.folders.join("\n")}`}
        strong
        selected={page?.projectId === project.id}
        onOpen={() => {
          setOpen(true);
          openProjectPage(project.id, "overview");
        }}
        contextOnly
        menu={projectMenu(project, sections, count, actions)}
        aside={
          <button
            type="button"
            aria-label={`Open the ${project.name} coordinator`}
            title="Coordinator"
            aria-current={coordinatorSelected ? "page" : undefined}
            onClick={() => actions.openCoordinator(project)}
            className={cn(
              "grid size-6 place-items-center rounded-md outline-none hover:bg-sidebar-accent-foreground/10 focus-visible:ring-2 focus-visible:ring-sidebar-ring",
              // Shown on hover only, unless the coordinator is open: one robot per project row was clutter.
              coordinatorSelected
                ? "bg-sidebar-accent-foreground/10 text-foreground"
                : "text-muted-foreground opacity-0 transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-100",
            )}
          >
            <BotIcon className="size-4" />
          </button>
        }
      />
      <CollapsibleContent>
        <div className="pb-1">
          {count > 0 || workers.length > 0 || first === undefined ? null : (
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
          <ConversationList
            conversations={workers}
            workspace={workspace}
            selectedId={selectedId}
            actions={actions}
            inset={WORKER_X}
          />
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
      />
    </div>
  );
}

/**
 * Where a project's conversations start, in pixels: exactly the project's name, so each one's first letter sits right
 * under the project's (its icon starts 12 in, is 16 wide and 8 apart from the name). There are only these two tiers, so
 * the workers a coordinator started sit at the same place.
 */
const NAME_X = 36;
const WORKER_X = NAME_X;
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
}: {
  conversations: ConversationInfo[];
  workspace: Workspace;
  /** Name each conversation's project after its title, for a list that mixes projects. */
  showProject?: boolean;
  selectedId: number | undefined;
  actions: Actions;
  /** Pixels before each title; a conversation has no icon, so this is where its text starts. */
  inset?: number;
}) {
  if (conversations.length === 0) return null;
  return (
    <ul>
      {conversations.map((conversation) => {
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
              onOpen={() => actions.open(conversation.id)}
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
      run: () =>
        actions.confirm({
          title: `Delete "${conversation.title}"?`,
          description: "Files stay.",
          confirm: "Delete",
          run: () => workspaceApi.deleteConversation(conversation.id),
        }),
    },
  ];
}

type TriggerProps = {
  className: string;
  style?: { paddingLeft: number };
  onClick?: () => void;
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
  onOpen?: () => void;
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
        <button
          type="button"
          aria-label={add.label}
          title={add.label}
          onClick={add.run}
          className="absolute inset-y-0 right-7 grid w-6 place-items-center bg-transparent text-muted-foreground opacity-0 outline-none transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring pointer-coarse:opacity-100"
        >
          <SquarePenIcon className="size-3.5" />
        </button>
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
