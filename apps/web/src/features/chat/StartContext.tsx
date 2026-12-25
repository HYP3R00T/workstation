// The row above a new conversation's message box: which machine it runs on, which project it works in (or none), and
// a "…" menu of what else can be set before the first message. Choosing a project files the conversation in its first
// section; Core then starts it with that project's model, thinking level, tools and skills.
import type { Project, Section, Workspace } from "@workstation/protocol";
import {
  Button,
  CHOSEN_ROW,
  ChosenDot,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  IconButton,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workstation/ui";
import {
  ChevronDownIcon,
  FolderIcon,
  LaptopIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { ProjectDialog } from "@/features/conversations/ProjectDialog.tsx";
import { knownMachines, LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { openProjectSettings } from "@/state/project-settings.ts";
import { useToolbox } from "@/state/toolbox.ts";

const CHIP = "h-7 gap-1.5 px-2 text-xs font-normal text-muted-foreground";

export function StartContext({
  workspace,
  sectionId,
  onSection,
}: {
  workspace: Workspace | undefined;
  /** The section the conversation will go in; none: outside every project. */
  sectionId: string | undefined;
  onSection: (sectionId: string | undefined) => void;
}) {
  const projects = workspace?.projects ?? [];
  const sections = workspace?.sections ?? [];
  const section = sections.find((item) => item.id === sectionId);
  const project = projects.find((item) => item.id === section?.projectId);
  const own = sections.filter((item) => item.projectId === project?.id);
  const [picking, setPicking] = useState(false);
  const [creating, setCreating] = useState(false);
  // Pointer state rather than a CSS hover rule, so the icon swaps the same on every device.
  const [overChip, setOverChip] = useState(false);
  const pick = (next: Project | undefined) => {
    setPicking(false);
    if (next === undefined) return onSection(undefined);
    if (next.id === project?.id) return;
    const first = sections.find((item) => item.projectId === next.id);
    if (first !== undefined) onSection(first.id);
  };
  return (
    <div className="flex items-center gap-1 px-1 pb-2">
      <MachineChip />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: hover and focus only reveal the project name; the control inside is focusable */}
      <div
        onPointerEnter={() => setOverChip(true)}
        onPointerLeave={() => setOverChip(false)}
        onFocus={() => setOverChip(true)}
        onBlur={() => setOverChip(false)}
        className="flex h-7 items-center rounded-md text-xs hover:bg-muted"
      >
        {project === undefined ? (
          <span className="grid size-7 place-items-center text-muted-foreground">
            <FolderIcon className="size-3.5" />
          </span>
        ) : (
          <Hint
            label="Don't work in a project"
            render={
              <button
                type="button"
                aria-label="Don't work in a project"
                onClick={() => onSection(undefined)}
                className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          >
            {overChip ? (
              <XIcon className="size-3.5" />
            ) : (
              <ProjectIcon
                icon={project.icon}
                color={project.color}
                className="size-3.5"
              />
            )}
          </Hint>
        )}
        <Popover open={picking} onOpenChange={setPicking}>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="Project"
                className="flex h-7 items-center gap-1.5 rounded-md pr-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          >
            <span
              className={
                project === undefined
                  ? "text-muted-foreground"
                  : "text-foreground"
              }
            >
              {project?.name ?? "No project"}
            </span>
            <ChevronDownIcon className="size-3 opacity-60" />
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="w-max max-w-(--available-width) min-w-64 gap-0 p-1"
          >
            {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a list of options is the ARIA listbox pattern */}
            <ul className="max-h-64 overflow-y-auto" role="listbox">
              {projects.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={item.id === project?.id}
                    onClick={() => pick(item)}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted"
                  >
                    <ProjectIcon icon={item.icon} color={item.color} />
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        item.id === project?.id && CHOSEN_ROW,
                      )}
                    >
                      {item.name}
                    </span>
                    {item.id === project?.id ? <ChosenDot /> : null}
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-1 border-t pt-1">
              <button
                type="button"
                onClick={() => {
                  setPicking(false);
                  setCreating(true);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted"
              >
                <PlusIcon className="size-4" />
                New project
              </button>
              <button
                type="button"
                aria-pressed={project === undefined}
                onClick={() => pick(undefined)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted"
              >
                <XIcon className="size-4" />
                <span
                  className={cn(
                    "min-w-0 flex-1",
                    project === undefined && CHOSEN_ROW,
                  )}
                >
                  Don't work in a project
                </span>
                {project === undefined ? <ChosenDot /> : null}
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
      <MoreMenu
        project={project}
        section={section}
        sections={own}
        onSection={onSection}
      />
      <ProjectDialog
        open={creating}
        project={undefined}
        onClose={() => setCreating(false)}
      />
    </div>
  );
}

/** Every machine this browser knows; for now only this computer, but a second one slots into the list. */
function MachineChip() {
  const machines = knownMachines();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label="Machine"
            className={CHIP}
          />
        }
      >
        <LaptopIcon className="size-3.5" />
        {LOCAL_MACHINE.name}
        <ChevronDownIcon className="size-3 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Run on</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={LOCAL_MACHINE.id}>
            {machines.map((machine) => (
              <DropdownMenuRadioItem key={machine.id} value={machine.id}>
                <LaptopIcon />
                {machine.name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** What else can be chosen before the first message: its section, and the places the rest is set. */
function MoreMenu({
  project,
  section,
  sections,
  onSection,
}: {
  project: Project | undefined;
  section: Section | undefined;
  sections: Section[];
  onSection: (sectionId: string | undefined) => void;
}) {
  const toolbox = useToolbox();
  // The setup sidebar lists the tools and skills this conversation starts with, over its project's.
  const showSetup = () => toolbox.toggle(true);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton label="More options" className="text-muted-foreground" />
        }
      >
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-60">
        {sections.length > 1 ? (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel>Section</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={section?.id ?? ""}
                onValueChange={onSection}
              >
                {sections.map((item) => (
                  <DropdownMenuRadioItem key={item.id} value={item.id}>
                    {item.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem onClick={showSetup}>
          <SlidersHorizontalIcon />
          Tools and skills
        </DropdownMenuItem>
        {project === undefined ? null : (
          <DropdownMenuItem onClick={() => openProjectSettings(project.id)}>
            <SettingsIcon />
            {project.name} settings
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
