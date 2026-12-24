import type {
  ConversationInfo,
  Project,
  Section,
  Workspace,
} from "@workstation/protocol";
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
  Columns2Icon,
  EllipsisIcon,
  EraserIcon,
  FolderPlusIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  SquareKanbanIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react";
import type { ReactNode } from "react";
import { deleteSpec } from "@/components/dialogs.tsx";
import {
  type ExportFormat,
  exportConversation,
} from "@/components/export-conversation.tsx";
import { openProjectPage } from "@/state/project-page.ts";
import { openProjectSettings } from "@/state/project-settings.ts";
import { markUnread } from "@/state/run-state.ts";
import { workspaceApi } from "@/state/workspace.ts";
import type { Actions, Entry } from "./list-types.ts";

export function projectMenu(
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
            label: "Clear Lead",
            icon: <EraserIcon />,
            destructive: true,
            run: () =>
              actions.confirm({
                title: `Clear the ${project.name} Lead?`,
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

export function conversationMenu(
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
    {
      kind: "submenu",
      label: "Export",
      items: [
        { key: "markdown", label: "Markdown" },
        { key: "html", label: "HTML page" },
      ].map(({ key, label }) => ({
        key,
        label,
        run: () =>
          void exportConversation(conversation.id, key as ExportFormat),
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

/** The parts of the two menus, which Base UI keeps apart. */
const DROPDOWN = {
  Group: DropdownMenuGroup,
  Label: DropdownMenuLabel,
  Separator: DropdownMenuSeparator,
  Item: DropdownMenuItem,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
};

const CONTEXT = {
  Group: ContextMenuGroup,
  Label: ContextMenuLabel,
  Separator: ContextMenuSeparator,
  Item: ContextMenuItem,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
};

function Entries({
  entries,
  parts: Menu,
}: {
  entries: Entry[];
  parts: typeof DROPDOWN | typeof CONTEXT;
}) {
  return entries.map((entry, index) => {
    const key = `${entry.kind}-${index}`;
    switch (entry.kind) {
      case "label":
        // Base UI needs a group around a group label, or opening the menu throws.
        return (
          <Menu.Group key={key}>
            <Menu.Label>{entry.label}</Menu.Label>
          </Menu.Group>
        );
      case "separator":
        return <Menu.Separator key={key} />;
      case "item":
        return (
          <Menu.Item
            key={key}
            onClick={entry.run}
            {...(entry.destructive ? { variant: "destructive" as const } : {})}
          >
            {entry.icon}
            {entry.label}
          </Menu.Item>
        );
      default:
        return (
          <Menu.Sub key={key}>
            <Menu.SubTrigger>{entry.label}</Menu.SubTrigger>
            <Menu.SubContent>
              {entry.items.map((item) => (
                <Menu.Item key={item.key} onClick={item.run}>
                  {item.label}
                </Menu.Item>
              ))}
            </Menu.SubContent>
          </Menu.Sub>
        );
    }
  });
}

/** A row's "…" button and its menu: shown on hover, on focus, while open, and always on touch screens. */
export function MoreMenu({
  label,
  entries,
  onOpenChange,
  className,
}: {
  label: string | undefined;
  entries: Entry[];
  onOpenChange: (open: boolean) => void;
  className: string;
}) {
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        aria-label={label}
        className={cn(
          "absolute grid w-7 place-items-center text-muted-foreground opacity-0 outline-none transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-popup-open:opacity-100 pointer-coarse:opacity-100",
          className,
        )}
      >
        <EllipsisIcon className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44">
        <Entries entries={entries} parts={DROPDOWN} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The same menu on right-click, anywhere on the row. */
export function WithContextMenu({
  entries,
  onOpenChange,
  children,
}: {
  entries: Entry[];
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <ContextMenu onOpenChange={onOpenChange}>
      <ContextMenuTrigger render={<div />}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-44">
        <Entries entries={entries} parts={CONTEXT} />
      </ContextMenuContent>
    </ContextMenu>
  );
}
