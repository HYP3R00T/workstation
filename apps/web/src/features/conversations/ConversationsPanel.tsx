// The secondary sidebar's conversations: the coordinator first, then what is pinned, every project's tree, and the
// conversations outside every project. Every row has the same menu twice: from its "…" button, and on right-click.

import type { Project, Workspace } from "@workstation/protocol";
import { FolderPlusIcon } from "lucide-react";
import { useMemo, useState } from "react";
import {
  ConfirmDialog,
  type ConfirmSpec,
  FormDialog,
  type FormSpec,
} from "@/components/dialogs.tsx";
import { useUnreadSet } from "@/state/run-state.ts";
import { openConversation, openSpace, startDraft } from "@/state/tabs.ts";
import { ConversationList, Row } from "./ConversationRow.tsx";
import { CoordinatorButton } from "./CoordinatorButton.tsx";
import { HeadingActions } from "./HeadingActions.tsx";
import { inProject } from "./in-project.ts";
import type { Actions } from "./list-types.ts";
import { ProjectDialog } from "./ProjectDialog.tsx";
import {
  ArchivedList,
  GroupHeading,
  type ProjectSort,
  ProjectTree,
} from "./ProjectTree.tsx";
import { closeProjects } from "./project-folds.ts";

export function ConversationsPanel({
  workspace: all,
  selectedId,
}: {
  workspace: Workspace | undefined;
  /** The conversation in view; the one beside the Lead when there is one. */
  selectedId: number | undefined;
}) {
  const [form, setForm] = useState<FormSpec>();
  const [projectDialog, setProjectDialog] = useState<{
    project: Project | undefined;
  }>();
  const [confirm, setConfirm] = useState<ConfirmSpec>();
  const unread = useUnreadSet();
  // The lists leave out side chats, and archived conversations: each project, and No project, keeps those under Archived.
  const workspace = useMemo(
    () =>
      all === undefined
        ? undefined
        : {
            ...all,
            conversations: all.conversations.filter(
              (item) => item.archived !== true && item.sideOf === undefined,
            ),
          },
    [all],
  );
  const archived =
    all?.conversations.filter((item) => item.archived === true) ?? [];

  const actions: Actions = {
    open: openConversation,
    openProject: (project, behind) => openSpace(project.id, behind),
    newConversation: (section) => startDraft(section?.id),
    editProject: (project) => setProjectDialog({ project }),
    form: setForm,
    confirm: setConfirm,
    unread,
  };

  const newProject = () => setProjectDialog({ project: undefined });

  // Conversations outside every project, with the coordinator's own workers.
  const [looseSort, setLooseSort] = useState<LooseSort>(() =>
    localStorage.getItem(LOOSE_SORT_KEY) === "updated" ? "updated" : "created",
  );
  const chooseLooseSort = (next: LooseSort) => {
    setLooseSort(next);
    localStorage.setItem(LOOSE_SORT_KEY, next);
  };
  const loose =
    workspace?.conversations
      .filter(
        (item) =>
          item.pinned !== true &&
          item.id !== workspace.coordinator &&
          (item.workerOf === workspace.coordinator ||
            (item.sectionId === undefined && item.workerOf === undefined)),
      )
      .sort((a, b) =>
        looseSort === "created"
          ? b.createdAt - a.createdAt
          : b.updatedAt - a.updatedAt,
      ) ?? [];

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
  const [looseOpen, setLooseOpen] = useState(true);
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
      {workspace === undefined ? null : (
        <CoordinatorButton
          workspace={workspace}
          selected={selectedId === workspace.coordinator}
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
                selectedId={selectedId}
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
            <HeadingActions
              things="projects"
              sort={sort}
              sorts={["created", "updated", "manual"]}
              onSort={chooseSort}
              onCollapse={() =>
                closeProjects(workspace?.projects.map((item) => item.id) ?? [])
              }
              newLabel="New project"
              onNew={newProject}
            />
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
                    selectedId={selectedId}
                    actions={actions}
                  />
                ))}
          </>
        )}
        {workspace === undefined ? null : (
          <>
            <GroupHeading
              title="No project"
              open={looseOpen}
              onToggle={() => setLooseOpen(!looseOpen)}
              className="mt-3"
              actions={
                <HeadingActions
                  things="conversations"
                  sort={looseSort}
                  sorts={["created", "updated"]}
                  onSort={chooseLooseSort}
                  newLabel="New conversation"
                  onNew={() => actions.newConversation(undefined)}
                />
              }
            />
            {!looseOpen ? null : (
              <>
                <ConversationList
                  conversations={loose}
                  workspace={workspace}
                  selectedId={selectedId}
                  actions={actions}
                />
                <ArchivedList
                  conversations={looseArchived}
                  workspace={workspace}
                  selectedId={selectedId}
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

type LooseSort = "created" | "updated";

const LOOSE_SORT_KEY = "workstation.loose.sort";
