// The row above a new conversation's message box: which machine it runs on, which project it works in (or none), and
// a "…" menu of what else can be set before the first message. Choosing a project files the conversation in its first
// section; Core then starts it with that project's model, thinking level, tools and skills.
import type { Project, Section, Workspace } from "@workstation/protocol";
import {
  CheckIcon,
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
import { useShell } from "@/app/shell.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { ProjectDialog } from "@/features/conversations/ProjectDialog.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { knownMachines, LOCAL_MACHINE } from "@/features/machines/machines.ts";
import { openProjectSettings } from "@/features/projects/open.ts";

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
      <div className="group/project flex items-center">
        <Popover open={picking} onOpenChange={setPicking}>
          <PopoverTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                aria-label="Project"
                className={CHIP}
              />
            }
          >
            {project === undefined ? (
              <FolderIcon className="size-3.5" />
            ) : (
              <ProjectIcon
                icon={project.icon}
                color={project.color}
                className="size-3.5"
              />
            )}
            <span className={project === undefined ? "" : "text-foreground"}>
              {project?.name ?? "No project"}
            </span>
            <ChevronDownIcon className="size-3 opacity-60" />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 gap-0 p-0">
            <Command>
              <CommandInput placeholder="Find a project" />
              <CommandList>
                <CommandEmpty>No project matches.</CommandEmpty>
                <CommandGroup>
                  {projects.map((item) => (
                    <CommandItem
                      key={item.id}
                      value={`${item.name} ${item.id}`}
                      onSelect={() => pick(item)}
                    >
                      <ProjectIcon icon={item.icon} color={item.color} />
                      <span className="truncate">{item.name}</span>
                      {item.id === project?.id ? (
                        <CheckIcon className="ml-auto" />
                      ) : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
              <CommandSeparator />
              <CommandGroup>
                <CommandItem
                  value="new project"
                  onSelect={() => {
                    setPicking(false);
                    setCreating(true);
                  }}
                >
                  <PlusIcon />
                  New project
                </CommandItem>
                <CommandItem
                  value="don't work in a project"
                  onSelect={() => pick(undefined)}
                >
                  <XIcon />
                  Don't work in a project
                  {project === undefined ? (
                    <CheckIcon className="ml-auto" />
                  ) : null}
                </CommandItem>
              </CommandGroup>
            </Command>
          </PopoverContent>
        </Popover>
        {project === undefined ? null : (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Don't work in a project"
                  className="-ml-1 size-5 text-muted-foreground opacity-0 group-focus-within/project:opacity-100 group-hover/project:opacity-100 [@media(hover:none)]:opacity-100"
                  onClick={() => onSection(undefined)}
                />
              }
            >
              <XIcon className="size-3" />
            </TooltipTrigger>
            <TooltipContent>Don't work in a project</TooltipContent>
          </Tooltip>
        )}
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
      <DropdownMenuContent align="start" className="w-56">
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
  const shell = useShell();
  // The setup sidebar lists the tools and skills this conversation starts with, over its project's.
  const showSetup = () => {
    if (!shell.isOpen("right")) shell.toggle("right");
  };
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="More options"
                  className="size-7 text-muted-foreground"
                />
              }
            />
          }
        >
          <MoreHorizontalIcon />
        </TooltipTrigger>
        <TooltipContent>More options</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" className="w-60">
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
