// Every project with its sections and conversations, folding.

import type {
  ConversationInfo,
  Project,
  Section,
  Workspace,
} from "@workstation/protocol";
import {
  Collapsible,
  CollapsibleContent,
  cn,
  Hint,
  StatusIcon,
} from "@workstation/ui";
import {
  ArchiveIcon,
  ArrowUpDownIcon,
  CalendarPlusIcon,
  ChevronRightIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  SquarePenIcon,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import {
  openProjectPage,
  useProjectPage,
} from "@/state/window/project-page.ts";
import { asksBehind } from "@/state/window/tabs.ts";
import { spaceState } from "@/state/workspace/space-state.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";
import {
  ConversationList,
  ICON_STEP,
  NAME_X,
  Row,
} from "./ConversationRow.tsx";
import { projectMenu } from "./list-menus.tsx";
import type { Actions, Entry } from "./list-types.ts";
import { setProjectOpen, useProjectOpen } from "./project-folds.ts";

export type ProjectSort = "created" | "updated" | "manual";

export const SORTS: Record<
  ProjectSort,
  { label: string; icon: typeof HistoryIcon }
> = {
  created: { label: "Date created", icon: CalendarPlusIcon },
  updated: { label: "Last updated", icon: HistoryIcon },
  manual: { label: "Manual order", icon: ArrowUpDownIcon },
};

/** A group's heading: a collapsible title, and its small actions. */
export function GroupHeading({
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
        <div className="flex items-center">{actions}</div>
      )}
    </div>
  );
}

/** How many conversations a project or section lists before Show more. */
const SHORT_LIST = 4;

export function ProjectTree({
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
  const { dot } = useMemo(
    () => spaceState(workspace, project.id, actions.unread),
    [workspace, project.id, actions.unread],
  );
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Row
        inset={12}
        // On hover the project's icon gives way to the arrow that opens and closes its list.
        icon={
          <span className="flex transition-opacity duration-(--motion-duration) group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 pointer-coarse:opacity-0">
            <ProjectIcon
              icon={project.icon}
              color={project.color}
              project={project.id}
            />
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
        title={`Open the ${project.name} Lead\n${project.folders.join("\n")}`}
        strong={open}
        selected={coordinatorSelected}
        onOpen={(event) => actions.openProject(project, asksBehind(event))}
        {...(dot === undefined
          ? {}
          : { trailing: <StatusIcon status={dot} dot /> })}
        asideStays={dashboardOpen}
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
                    : "text-muted-foreground opacity-0 transition-opacity duration-(--motion-duration) group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 hover:text-foreground pointer-coarse:opacity-100",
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
          keep: `section:${section.id}`,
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

/** A closed "Archived" row at the end of a list that opens to the archived conversations, each with Restore. */
export function ArchivedList({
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
