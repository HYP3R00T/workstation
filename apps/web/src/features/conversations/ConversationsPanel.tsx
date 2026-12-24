// The secondary sidebar's threads. By default it shows one project at a time, chosen from its header: the project's
// coordinator first, then its threads grouped by urgency (Needs you, Running, Review, Done this week), each row's
// second line the one fact you would open it to learn. "No project" lists the chats outside every project the same
// way, and "All projects" shows every project's tree. Every row has the same menu twice: from its "…" button, and on
// right-click.

import type { Project, Workspace } from "@workstation/protocol";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
} from "@workstation/ui";
import {
  CheckIcon,
  FolderPlusIcon,
  ListFilterIcon,
  PlusIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  ConfirmDialog,
  type ConfirmSpec,
  FormDialog,
  type FormSpec,
} from "@/components/dialogs.tsx";
import { useUnread } from "@/state/run-state.ts";
import { openSide } from "@/state/side.ts";
import { placeOf, workspaceApi } from "@/state/workspace.ts";
import { ConversationList, Row } from "./ConversationRow.tsx";
import { FocusedThreads } from "./FocusedThreads.tsx";
import { FoundLines } from "./FoundLines.tsx";
import { inProject } from "./in-project.ts";
import { AthenaRow, ListHeader } from "./ListHeader.tsx";
import { ALL, LOOSE } from "./list-focus.ts";
import type { Actions } from "./list-types.ts";
import { ProjectDialog } from "./ProjectDialog.tsx";
import {
  ArchivedList,
  GroupHeading,
  type ProjectSort,
  ProjectTree,
  SORTS,
} from "./ProjectTree.tsx";
import { closeProjects } from "./project-folds.ts";

export function ConversationsPanel({
  workspace: all,
  selectedId,
  showing,
  onSelect,
  onNew,
}: {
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
  const focused = focus !== ALL && workspace !== undefined;
  return (
    <div className="flex h-full flex-col">
      <h2 className="sr-only">{focused ? "Threads" : "Conversations"}</h2>
      {workspace === undefined ? null : (
        <>
          <ListHeader
            workspace={workspace}
            focus={focus}
            onFocus={chooseFocus}
            onNewProject={newProject}
            onNew={() =>
              actions.newConversation(
                !focused
                  ? here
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
        </>
      )}
      {focused ? (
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
      ) : workspace !== undefined && search.trim() !== "" ? (
        <nav aria-label="Found" className="min-h-0 flex-1 overflow-y-auto pb-2">
          <ConversationList
            conversations={workspace.conversations
              .filter((item) =>
                item.title.toLowerCase().includes(search.trim().toLowerCase()),
              )
              .sort((a, b) => b.updatedAt - a.updatedAt)}
            showProject
            workspace={workspace}
            selectedId={showing ? selectedId : undefined}
            actions={actions}
          />
          <FoundLines search={search} onOpen={actions.open} />
        </nav>
      ) : (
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
                      <DropdownMenuItem
                        key={key}
                        onClick={() => chooseSort(key)}
                      >
                        <Icon />
                        {label}
                        {sort === key ? (
                          <CheckIcon className="ml-auto" />
                        ) : null}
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
              {workspace === undefined ||
              workspace.projects.length > 0 ? null : (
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
      )}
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

const FOCUS_KEY = "workstation.projects.focus";
