// Making or editing a project: its icon and colour, name, folders and, when editing, its instructions and the
// command that checks the agent's edits.
import {
  type ProjectIcon as IconId,
  PROJECT_ICONS,
  type Project,
  type ProjectColor,
  type UsedFolder,
} from "@workstation/protocol";
import {
  Button,
  ColorChoice,
  DialogShell,
  GlyphChoice,
  Hint,
  Input,
  Label,
  PickerGroup,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Section,
  Textarea,
} from "@workstation/ui";
import { useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import {
  COLORS,
  ProjectIcon,
  useProjectColor,
} from "@/components/ProjectIcon.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { useFormDraft } from "@/state/drafts/drafts.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";

type Draft = {
  name: string;
  icon: IconId;
  color: ProjectColor;
  folders: string[];
  instructions: string;
};

const EMPTY: Draft = {
  name: "",
  icon: "folder",
  color: "default",
  folders: [],
  instructions: "",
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
  const start: Draft =
    project === undefined
      ? EMPTY
      : {
          name: project.name,
          icon: project.icon,
          color: project.color,
          folders: project.folders,
          instructions: project.instructions ?? "",
        };
  // Closed by accident, it opens as it was left; Cancel starts over.
  const [draft, setDraft, drop] = useFormDraft(
    `project:${project?.id ?? ""}`,
    start,
    project === undefined ? "" : JSON.stringify(start),
  );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const used =
    useFetched<UsedFolder[]>(
      open && project === undefined ? "/api/used-folders" : undefined,
    ).value ?? [];
  const [shown, setShown] = useState<{ open: boolean; project?: Project }>({
    open: false,
  });
  if (shown.open !== open || shown.project !== project) {
    setShown({ open, ...(project === undefined ? {} : { project }) });
    setProblem(undefined);
    setBusy(false);
  }
  const set = (change: Partial<Draft>) =>
    setDraft((current) => ({ ...current, ...change }));

  const cancel = () => {
    drop();
    onClose();
  };
  const submit = async () => {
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
    if (problem === undefined) cancel();
    else setProblem(problem);
  };

  return (
    <DialogShell
      open={open}
      onClose={onClose}
      onCancel={cancel}
      size="md"
      title={project === undefined ? "New project" : "Edit project"}
      submitLabel={project === undefined ? "Create" : "Save"}
      busy={busy}
      submitDisabled={draft.name.trim() === ""}
      {...(problem === undefined ? {} : { error: problem })}
      onSubmit={submit}
    >
      <div className="flex items-end gap-2">
        <IconPicker
          icon={draft.icon}
          color={draft.color}
          project={project?.id}
          onChange={set}
        />
        <div className="grid min-w-0 flex-1 gap-1.5">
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
      <Section title="Folders">
        <AppFolders
          agentsChange
          folders={draft.folders.map((path, i) =>
            i === 0 && draft.folders.length > 1
              ? { path, badges: ["Main"] }
              : path,
          )}
          offers={
            project === undefined && draft.folders.length === 0 ? used : []
          }
          onAdd={(paths) =>
            set({
              folders: [...draft.folders, ...paths],
              ...(project === undefined && draft.name.trim() === ""
                ? { name: paths[0]?.split("/").findLast(Boolean) ?? "" }
                : {}),
            })
          }
          onRemove={(path) =>
            set({ folders: draft.folders.filter((item) => item !== path) })
          }
        />
      </Section>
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
    </DialogShell>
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
  project,
  onChange,
}: {
  icon: IconId;
  color: ProjectColor;
  /** Its id, once it is made. */
  project?: string | undefined;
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
          <Hint
            label="Icon and colour"
            render={
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Icon and colour"
              />
            }
          />
        }
      >
        <ProjectIcon icon={icon} color={color} project={project} />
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
