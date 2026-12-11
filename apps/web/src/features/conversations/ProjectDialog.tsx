// Making or editing a project: its icon and colour, name, folders and, when editing, its instructions and the
// command that checks the agent's edits.
import {
  type ProjectIcon as IconId,
  PROJECT_ICONS,
  type Project,
  type ProjectColor,
} from "@workstation/protocol";
import { FolderIcon, FolderPlusIcon, XIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group.tsx";
import { FolderPicker } from "./FolderPicker.tsx";
import { COLORS, ProjectIcon, useProjectColor } from "./ProjectIcon.tsx";
import { workspaceApi } from "./workspace.ts";

type Draft = {
  name: string;
  icon: IconId;
  color: ProjectColor;
  folders: string[];
  instructions: string;
  checkCommand: string;
};

const EMPTY: Draft = {
  name: "",
  icon: "folder",
  color: "default",
  folders: [],
  instructions: "",
  checkCommand: "",
};

/** `project` undefined makes a new one. Open while `open` is true. */
export function ProjectDialog({
  open,
  project,
  onClose,
}: {
  open: boolean;
  project: Project | undefined;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  // Each opening starts from the project as it is.
  const [shown, setShown] = useState<{ open: boolean; project?: Project }>({
    open: false,
  });
  if (shown.open !== open || shown.project !== project) {
    setShown({ open, ...(project === undefined ? {} : { project }) });
    setDraft(
      project === undefined
        ? EMPTY
        : {
            name: project.name,
            icon: project.icon,
            color: project.color,
            folders: project.folders,
            instructions: project.instructions ?? "",
            checkCommand: project.checkCommand ?? "",
          },
    );
    setProblem(undefined);
    setBusy(false);
  }
  const set = (change: Partial<Draft>) =>
    setDraft((current) => ({ ...current, ...change }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (draft.folders.length === 0) return setProblem("Add a folder.");
    setBusy(true);
    const problem =
      project === undefined
        ? await workspaceApi.createProject({
            name: draft.name,
            folders: draft.folders,
            icon: draft.icon,
            color: draft.color,
          })
        : await workspaceApi.updateProject(project.id, draft);
    setBusy(false);
    if (problem === undefined) onClose();
    else setProblem(problem);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {project === undefined ? "New project" : "Edit project"}
            </DialogTitle>
          </DialogHeader>
          <div className="flex items-end gap-2">
            <IconPicker icon={draft.icon} color={draft.color} onChange={set} />
            <div className="grid flex-1 gap-1.5">
              <Label htmlFor="project-name">Name</Label>
              <Input
                id="project-name"
                value={draft.name}
                required
                autoFocus
                onChange={(event) => set({ name: event.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Folders</Label>
            <ul className="grid gap-1">
              {draft.folders.map((folder, index) => (
                <li
                  key={folder}
                  className="flex items-center gap-2 rounded-lg bg-muted/50 py-1 pr-1 pl-2.5"
                >
                  <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-xs"
                    title={folder}
                  >
                    {folder}
                  </span>
                  {index === 0 && draft.folders.length > 1 ? (
                    <span className="text-xs text-muted-foreground">Main</span>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${folder}`}
                    onClick={() =>
                      set({
                        folders: draft.folders.filter(
                          (item) => item !== folder,
                        ),
                      })
                    }
                  >
                    <XIcon />
                  </Button>
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="justify-self-start"
              onClick={() => setPicking(true)}
            >
              <FolderPlusIcon />
              Add folder
            </Button>
          </div>
          {project === undefined ? null : (
            <div className="grid gap-1.5">
              <Label htmlFor="project-instructions">Instructions</Label>
              <Textarea
                id="project-instructions"
                rows={4}
                value={draft.instructions}
                onChange={(event) => set({ instructions: event.target.value })}
              />
            </div>
          )}
          {project === undefined ? null : (
            <div className="grid gap-1.5">
              <Label htmlFor="project-check">Check after edits</Label>
              <Input
                id="project-check"
                value={draft.checkCommand}
                placeholder="pnpm test"
                className="font-mono"
                onChange={(event) => set({ checkCommand: event.target.value })}
              />
            </div>
          )}
          {problem === undefined ? null : (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {project === undefined ? "Create" : "Save"}
            </Button>
          </DialogFooter>
        </form>
        <FolderPicker
          open={picking}
          start={draft.folders.at(-1)}
          onClose={() => setPicking(false)}
          onChoose={(paths) => {
            setPicking(false);
            const added = paths.filter((path) => !draft.folders.includes(path));
            if (added.length > 0)
              set({ folders: [...draft.folders, ...added] });
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function IconPicker({
  icon,
  color,
  onChange,
}: {
  icon: IconId;
  color: ProjectColor;
  onChange: (change: { icon?: IconId; color?: ProjectColor }) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Icon and colour"
            title="Icon and colour"
          />
        }
      >
        <ProjectIcon icon={icon} color={color} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto gap-3">
        <ToggleGroup
          aria-label="Colour"
          value={[color]}
          onValueChange={(value) => {
            const next = value[0] as ProjectColor | undefined;
            if (next !== undefined) onChange({ color: next });
          }}
          className="flex-wrap gap-1"
        >
          {COLORS.map((item) => (
            <ColorSwatch key={item} color={item} />
          ))}
        </ToggleGroup>
        <ToggleGroup
          aria-label="Icon"
          value={[icon]}
          onValueChange={(value) => {
            const next = value[0] as IconId | undefined;
            if (next !== undefined) onChange({ icon: next });
          }}
          className="grid grid-cols-7 gap-1"
        >
          {PROJECT_ICONS.map((item) => (
            <ToggleGroupItem
              key={item}
              value={item}
              aria-label={item}
              className="size-8 data-pressed:bg-accent"
            >
              <ProjectIcon icon={item} color={color} />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  );
}

export function ColorSwatch({ color }: { color: ProjectColor }) {
  const shade = useProjectColor(color);
  return (
    <ToggleGroupItem
      value={color}
      aria-label={color === "default" ? "No colour" : color}
      className="size-7 rounded-full p-0 data-pressed:ring-2 data-pressed:ring-foreground data-pressed:ring-offset-2 data-pressed:ring-offset-background"
    >
      <span
        className="size-5 rounded-full bg-muted-foreground"
        style={shade === undefined ? undefined : { backgroundColor: shade }}
      />
    </ToggleGroupItem>
  );
}
