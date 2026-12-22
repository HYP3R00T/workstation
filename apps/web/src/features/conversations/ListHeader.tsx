// The top of the conversation list: which project it shows, its board, a new thread, and the search.

import type { Workspace } from "@workstation/protocol";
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
  ChevronDownIcon,
  Columns2Icon,
  FolderPlusIcon,
  FolderTreeIcon,
  MessageCircleIcon,
  PlusIcon,
  SearchIcon,
  SquareKanbanIcon,
} from "lucide-react";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { openProjectPage } from "@/features/projects/project-page.ts";
import { Row } from "./ConversationRow.tsx";
import { ALL, LOOSE } from "./list-focus";
import type { Actions } from "./list-types.ts";
import { ProjectIcon } from "./ProjectIcon.tsx";

/** Athena, above every project: a conversation like the others, opened from here, beside another or in place of it. */
export function AthenaRow({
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

/** The list's one header: which project it shows (a menu of all of them), its board, a new thread, and a search. */
export function ListHeader({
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
  onSearch: (text: string) => void;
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
      {search === undefined ? null : (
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
