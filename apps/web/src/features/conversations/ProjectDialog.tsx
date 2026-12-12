// Making or editing a project: its icon and colour, name, folders and, when editing, its instructions and the
// command that checks the agent's edits.
import {
  type ProjectIcon as IconId,
  PROJECT_ICONS,
  type Project,
  type ProjectColor,
} from "@workstation/protocol";
import { type FormEvent, useState } from "react";
import {
  ColorChoice,
  GlyphChoice,
  PickerGroup,
} from "@/components/pickers.tsx";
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
import { FolderField } from "./FolderField.tsx";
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
          <FolderField
            folders={draft.folders}
            onChange={(folders) => set({ folders })}
            onPick={() => setPicking(true)}
          />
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

const EMOJI = [
  "🚀",
  "💡",
  "📚",
  "🧪",
  "🛠️",
  "🎨",
  "🎮",
  "🎵",
  "📷",
  "🎬",
  "📝",
  "📊",
  "🧠",
  "🤖",
  "🌍",
  "🏠",
  "💼",
  "🔒",
  "⚡",
  "🔥",
  "🌱",
  "🍎",
  "☕",
  "🐛",
  "🧩",
  "📦",
  "🔧",
  "🧭",
  "🎯",
  "🏆",
  "💬",
  "📅",
  "🧾",
  "🛰️",
  "🧰",
  "🪄",
  "🦊",
  "🐙",
  "🌙",
  "⭐",
];

/** The first emoji (grapheme) of what was typed or pasted, or undefined. */
function firstEmoji(text: string): string | undefined {
  const first = [
    ...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
      text.trim(),
    ),
  ][0]?.segment;
  return first !== undefined && /\p{Extended_Pictographic}/u.test(first)
    ? first
    : undefined;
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
  const [tab, setTab] = useState<"icons" | "emoji">(
    icon.startsWith("emoji:") ? "emoji" : "icons",
  );
  const [query, setQuery] = useState("");
  const [typed, setTyped] = useState("");
  const shown = PROJECT_ICONS.filter((item) =>
    item.includes(query.trim().toLowerCase()),
  );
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
      <PopoverContent align="start" className="w-72 gap-3 p-3">
        <div className="flex gap-1" role="tablist" aria-label="Kind of icon">
          {(["icons", "emoji"] as const).map((kind) => (
            <Button
              key={kind}
              type="button"
              role="tab"
              aria-selected={tab === kind}
              variant={tab === kind ? "secondary" : "ghost"}
              size="sm"
              onClick={() => setTab(kind)}
            >
              {kind === "icons" ? "Icons" : "Emoji"}
            </Button>
          ))}
        </div>
        {tab === "icons" ? (
          <>
            <PickerGroup
              label="Colour"
              grid
              value={color}
              onChange={(next) => onChange({ color: next as ProjectColor })}
            >
              {COLORS.map((item) => (
                <ProjectColorChoice
                  key={item}
                  color={item}
                  chosen={item === color}
                />
              ))}
            </PickerGroup>
            <Input
              type="search"
              value={query}
              placeholder="Search icons"
              aria-label="Search icons"
              onChange={(event) => setQuery(event.target.value)}
            />
            {shown.length === 0 ? (
              <p className="text-xs text-muted-foreground">No icon matches.</p>
            ) : (
              <PickerGroup
                label="Icon"
                grid
                value={icon}
                onChange={(next) => onChange({ icon: next as IconId })}
              >
                {shown.map((item) => (
                  <GlyphChoice
                    key={item}
                    value={item}
                    name={item}
                    chosen={item === icon}
                  >
                    <ProjectIcon icon={item} color={color} />
                  </GlyphChoice>
                ))}
              </PickerGroup>
            )}
          </>
        ) : (
          <>
            <Input
              value={typed}
              placeholder="Type or paste an emoji"
              aria-label="Type or paste an emoji"
              onChange={(event) => {
                setTyped(event.target.value);
                const emoji = firstEmoji(event.target.value);
                if (emoji !== undefined)
                  onChange({ icon: `emoji:${emoji}` as IconId });
              }}
            />
            <div className="grid grid-cols-8 gap-1">
              {EMOJI.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={emoji}
                  aria-pressed={icon === `emoji:${emoji}`}
                  onClick={() => onChange({ icon: `emoji:${emoji}` as IconId })}
                  className="grid size-7 place-items-center rounded-md text-base hover:bg-muted aria-pressed:bg-muted aria-pressed:ring-1 aria-pressed:ring-ring"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** A project colour on the theme on screen; "default" is the text colour. */
function ProjectColorChoice({
  color,
  chosen,
}: {
  color: ProjectColor;
  chosen: boolean;
}) {
  const shade = useProjectColor(color);
  return (
    <ColorChoice
      value={color}
      name={color === "default" ? "No colour" : color}
      color={shade ?? "var(--muted-foreground)"}
      chosen={chosen}
    />
  );
}
