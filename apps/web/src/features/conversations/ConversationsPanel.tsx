// The secondary sidebar's conversations: each project with its sections and their conversations, then conversations
// outside every project. (The coordinator has its own window.) A project with one section lists its conversations
// directly. Every row has the same menu twice: from its "…" button, and on right-click.
import type {
  ConversationInfo,
  Project,
  Section,
  Workspace,
} from "@workstation/protocol";
import {
  CheckIcon,
  ChevronRightIcon,
  EllipsisIcon,
  FolderPlusIcon,
  LoaderCircleIcon,
  MessageSquareIcon,
  NetworkIcon,
  SquarePenIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { SidebarHeader } from "@/components/SidebarHeader.tsx";
import {
  Collapsible,
  CollapsibleContent,
} from "@/components/ui/collapsible.tsx";
import {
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
} from "@/components/ui/context-menu.tsx";
import {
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
} from "@/components/ui/dropdown-menu.tsx";
import { openProjectSettings } from "@/features/projects/open.ts";
import { cn } from "@/lib/utils.ts";
import { ProjectDialog } from "./ProjectDialog.tsx";
import { ProjectIcon } from "./ProjectIcon.tsx";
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
    }
  | {
      kind: "submenu";
      label: string;
      items: { key: string; label: string; run: () => void }[];
    };

export function ConversationsPanel({
  workspace,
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
  };

  const newProject = () => setProjectDialog({ project: undefined });

  // "New conversation" goes where you are: the open conversation's section, else outside every project.
  const here = placeOf(workspace, selectedId).section;
  const loose =
    workspace?.conversations
      .filter(
        (item) =>
          item.sectionId === undefined &&
          item.id !== workspace.coordinator &&
          item.workerOf === undefined,
      )
      .sort((a, b) => b.updatedAt - a.updatedAt) ?? [];

  return (
    <div className="flex h-full flex-col">
      <SidebarHeader title="Conversations">
        <ControlButton label="New project" side="bottom" onClick={newProject}>
          <FolderPlusIcon />
        </ControlButton>
        <ControlButton
          label="New conversation"
          side="bottom"
          onClick={() => actions.newConversation(here)}
        >
          <SquarePenIcon />
        </ControlButton>
      </SidebarHeader>
      <nav
        aria-label="Projects and conversations"
        className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2"
      >
        <h2 className="px-2 pt-1 pb-1 text-xs font-semibold text-foreground/80">
          Projects
        </h2>
        {workspace === undefined || workspace.projects.length > 0 ? null : (
          <Row
            icon={<FolderPlusIcon />}
            label="New project"
            muted
            onOpen={newProject}
          />
        )}
        {workspace?.projects.map((project) => (
          <ProjectTree
            key={project.id}
            project={project}
            workspace={workspace}
            selectedId={showing ? selectedId : undefined}
            actions={actions}
          />
        ))}
        {workspace === undefined ? null : (
          <>
            <h2 className="px-2 pt-3 pb-1 text-xs font-semibold text-foreground/80">
              Conversations
            </h2>
            <ConversationList
              conversations={loose}
              workspace={workspace}
              selectedId={showing ? selectedId : undefined}
              actions={actions}
            />
            <WorkerGroup
              workers={workspace.conversations
                .filter((item) => item.workerOf === workspace.coordinator)
                .sort((a, b) => b.createdAt - a.createdAt)}
              workspace={workspace}
              selectedId={showing ? selectedId : undefined}
              actions={actions}
            />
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

function projectMenu(
  project: Project,
  sections: Section[],
  count: number,
  actions: Actions,
): Entry[] {
  const first = sections[0];
  return [
    { kind: "label", label: project.name },
    ...(first === undefined
      ? []
      : [
          {
            kind: "item" as const,
            label: "New conversation",
            run: () => actions.newConversation(first),
          },
        ]),
    {
      kind: "item",
      label: "New section",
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
    ...(project.coordinator === undefined
      ? []
      : [
          {
            kind: "item" as const,
            label: "Clear coordinator",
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
      label: "Project settings",
      run: () => openProjectSettings(project.id),
    },
    {
      kind: "item",
      label: "Delete project",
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
  selectedId,
  actions,
}: {
  project: Project;
  workspace: Workspace;
  selectedId: number | undefined;
  actions: Actions;
}) {
  const [open, setOpen] = useState(true);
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
          item.workerOf === undefined,
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  const count = sections.reduce(
    (total, section) => total + inSection(section).length,
    0,
  );
  const first = sections[0];
  const workers = workspace.conversations
    .filter(
      (item) =>
        project.coordinator !== undefined &&
        item.workerOf === project.coordinator,
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Row
        leading={
          count === 0 && workers.length === 0 && sections.length <= 1 ? (
            <span className="ml-1 size-6 shrink-0" />
          ) : (
            <button
              type="button"
              aria-label={
                open ? `Collapse ${project.name}` : `Expand ${project.name}`
              }
              aria-expanded={open}
              title={open ? "Collapse" : "Expand"}
              onClick={() => setOpen(!open)}
              className="ml-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              <ChevronRightIcon
                className={cn(
                  "size-3.5 transition-transform",
                  open && "rotate-90",
                )}
              />
            </button>
          )
        }
        icon={<ProjectIcon icon={project.icon} color={project.color} />}
        label={project.name}
        title={`${project.name}: open its coordinator\n${project.folders.join("\n")}`}
        strong
        selected={
          project.coordinator !== undefined &&
          project.coordinator === selectedId
        }
        onOpen={() => actions.openCoordinator(project)}
        trailing={count === 0 ? undefined : count}
        {...(first === undefined
          ? {}
          : {
              add: {
                label: "New conversation",
                run: () => actions.newConversation(first),
              },
            })}
        menuLabel={`${project.name} options`}
        menu={projectMenu(project, sections, count, actions)}
      />
      <CollapsibleContent>
        <div className="pb-1 pl-4">
          {sections.length === 1 && first !== undefined ? (
            <ConversationList
              conversations={inSection(first)}
              workspace={workspace}
              selectedId={selectedId}
              actions={actions}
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
          <WorkerGroup
            workers={workers}
            workspace={workspace}
            selectedId={selectedId}
            actions={actions}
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
      />
    </div>
  );
}

const WORKERS_SHOWN = 4;

/**
 * What a coordinator delegated, under it: newest first, the latest few and the rest behind "more". Each shows a
 * spinner while it works and a check when it has answered. Clearing the coordinator removes them.
 */
function WorkerGroup({
  workers,
  workspace,
  selectedId,
  actions,
}: {
  workers: ConversationInfo[];
  workspace: Workspace;
  selectedId: number | undefined;
  actions: Actions;
}) {
  const [all, setAll] = useState(false);
  if (workers.length === 0) return null;
  const shown = all ? workers : workers.slice(0, WORKERS_SHOWN);
  const hidden = workers.length - shown.length;
  return (
    <section aria-label="Delegated work" className="pt-1">
      <div className="flex h-6 items-center gap-1.5 px-2 text-xs text-muted-foreground">
        <NetworkIcon className="size-3" />
        <span>Delegated</span>
      </div>
      <ul>
        {shown.map((worker) => (
          <li key={worker.id}>
            <Row
              icon={
                worker.busy ? (
                  <LoaderCircleIcon
                    aria-label="Working"
                    className="animate-spin text-primary"
                  />
                ) : (
                  <CheckIcon aria-label="Done" />
                )
              }
              label={worker.title}
              selected={worker.id === selectedId}
              onOpen={() => actions.open(worker.id)}
              menuLabel={`${worker.title} options`}
              menu={conversationMenu(worker, workspace, actions)}
            />
          </li>
        ))}
      </ul>
      {workers.length <= WORKERS_SHOWN ? null : (
        <Row
          label={all ? "Show fewer" : `${hidden} more`}
          muted
          onOpen={() => setAll(!all)}
        />
      )}
    </section>
  );
}

function ConversationList({
  conversations,
  workspace,
  selectedId,
  actions,
}: {
  conversations: ConversationInfo[];
  workspace: Workspace;
  selectedId: number | undefined;
  actions: Actions;
}) {
  if (conversations.length === 0) return null;
  return (
    <ul>
      {conversations.map((conversation) => (
        <li key={conversation.id}>
          <Row
            icon={
              conversation.busy ? (
                <LoaderCircleIcon
                  aria-label="Answering"
                  className="animate-spin text-primary"
                />
              ) : (
                <MessageSquareIcon />
              )
            }
            label={conversation.title}
            selected={conversation.id === selectedId}
            onOpen={() => actions.open(conversation.id)}
            menuLabel={`${conversation.title} options`}
            menu={conversationMenu(conversation, workspace, actions)}
          />
        </li>
      ))}
    </ul>
  );
}

function conversationMenu(
  conversation: ConversationInfo,
  workspace: Workspace,
  actions: Actions,
): Entry[] {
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
  onClick?: () => void;
  title?: string;
  "aria-current"?: "page";
  children: ReactNode;
};

/**
 * One row of the list. Its "…" button sits inside it, the row's own height, and appears on hover, on focus, while its
 * menu is open, and always on touch screens. Right-click opens the same menu.
 */
function Row({
  leading,
  icon,
  label,
  title,
  selected = false,
  strong = false,
  heading = false,
  muted = false,
  trailing,
  onOpen,
  add,
  menu,
  menuLabel,
  render,
}: {
  /** A control drawn before the row's main button, such as a project's expand arrow. */
  leading?: ReactNode;
  icon?: ReactNode;
  label: string;
  title?: string;
  selected?: boolean;
  /** A project's row. */
  strong?: boolean;
  /** A section's heading, smaller and not clickable. */
  heading?: boolean;
  /** An action rather than an item, such as "New conversation". */
  muted?: boolean;
  trailing?: ReactNode;
  onOpen?: () => void;
  /** A small button shown on hover, before the menu: what it does and its action. */
  add?: { label: string; run: () => void };
  menu?: Entry[];
  menuLabel?: string;
  /** Draws the row's main control itself, such as a collapsible's trigger. */
  render?: (props: TriggerProps) => ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const inner: TriggerProps = {
    className: cn(
      "flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-md pl-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
      menu === undefined ? "pr-2" : add === undefined ? "pr-8" : "pr-14",
      heading
        ? "cursor-default text-xs font-medium text-muted-foreground"
        : "text-sm",
      strong && "font-medium",
      muted && "text-muted-foreground",
    ),
    ...(onOpen === undefined ? {} : { onClick: onOpen }),
    ...(title === undefined ? {} : { title }),
    ...(selected ? { "aria-current": "page" as const } : {}),
    children: (
      <>
        {icon === undefined ? null : (
          <span
            className={cn(
              "flex items-center gap-1 [&_svg:not([class*='size-'])]:size-4",
              selected ? "text-primary" : "text-muted-foreground",
            )}
          >
            {icon}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {trailing === undefined ? null : (
          <span className="text-xs font-normal text-muted-foreground tabular-nums group-hover/row:invisible group-has-data-popup-open/row:invisible">
            {trailing}
          </span>
        )}
      </>
    ),
  };
  const body = (
    <div
      className={cn(
        "group/row relative flex items-center rounded-md",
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
        <span className={inner.className}>{inner.children}</span>
      ) : (
        <button type="button" {...inner} />
      )}
      {add === undefined ? null : (
        <button
          type="button"
          aria-label={add.label}
          title={add.label}
          onClick={add.run}
          className="absolute inset-y-0 right-8 grid w-6 place-items-center rounded-md text-muted-foreground opacity-0 outline-none group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring pointer-coarse:opacity-100"
        >
          <SquarePenIcon className="size-4" />
        </button>
      )}
      {menu === undefined ? null : (
        <DropdownMenu onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger
            aria-label={menuLabel}
            className="absolute inset-y-0 right-0 grid w-8 place-items-center rounded-r-md text-muted-foreground opacity-0 outline-none group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-popup-open:opacity-100 pointer-coarse:opacity-100"
          >
            <EllipsisIcon className="size-4" />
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
