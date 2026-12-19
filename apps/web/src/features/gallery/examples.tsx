// One example for each gallery entry: only the component, with fixture props and just enough state to be tried. No
// captions, notes or extra switches around it. Nothing here talks to Core.

import {
  Badge,
  Button,
  Chip,
  ChoiceCard,
  ChoiceGrid,
  ColorChoice,
  ComingSoonBadge,
  ComingSoonRow,
  CopyBlock,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogShell,
  DialogTitle,
  EmptyState,
  FilterBox,
  type FolderItem,
  Folders,
  GlyphChoice,
  Hint,
  IconButton,
  Input,
  Label,
  ListRow,
  PageBar,
  PageHeader,
  PanelHeader,
  PickerGroup,
  Popover,
  PopoverCard,
  PopoverTrigger,
  RecommendedMark,
  Section,
  SegmentedControl,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
  StatusDot,
  StatusIcon,
  StepSlider,
  Switch,
  SwitchGroup,
} from "@workstation/ui";
import {
  AlignLeftIcon,
  BotIcon,
  ClockIcon,
  CodeIcon,
  CopyIcon,
  FileTextIcon,
  FolderIcon,
  GitBranchIcon,
  InboxIcon,
  LaptopIcon,
  ListIcon,
  MessageSquareIcon,
  MonitorIcon,
  MoonIcon,
  PanelRightIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
  SquarePenIcon,
  SunIcon,
  Trash2Icon,
  UploadIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

/** The steps of a context limit, for the StepSlider. */
const CONTEXT_STEPS = [
  { value: "64000", label: "64K" },
  { value: "128000", label: "128K" },
  { value: "200000", label: "200K" },
  { value: "400000", label: "400K" },
  { value: "1000000", label: "1M" },
  { value: "0", label: "Whole window" },
];

/** The preview's surface: the component in the middle, or full width for the ones that fill a page. */
function Page({
  children,
  center = false,
}: {
  children: ReactNode;
  center?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-h-60 flex-col justify-center gap-6 p-6",
        center && "items-center",
      )}
    >
      {children}
    </div>
  );
}

/** A grey bar standing in for text, so a frame shows the place without words. */
function Bar({ className }: { className?: string }) {
  return <span className={cn("h-2 rounded-full bg-muted", className)} />;
}

export function IconButtonExample() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 p-6">
      {/* A bar or header */}
      <div className="flex h-11 items-center gap-2 rounded-lg bg-muted/40 px-3">
        <Bar className="w-24 bg-foreground/15" />
        <span className="ml-auto flex items-center gap-0.5">
          <IconButton label="Show the toolbox" shortcut="Ctrl+B" side="bottom">
            <PanelRightIcon />
          </IconButton>
          <IconButton label="Close" side="bottom">
            <XIcon />
          </IconButton>
        </span>
      </div>
      {/* A section heading */}
      <div className="flex h-8 items-center gap-2">
        <Bar className="w-20 bg-foreground/25" />
        <span className="ml-auto flex items-center gap-0.5">
          <IconButton label="New" shortcut="N">
            <PlusIcon />
          </IconButton>
          <IconButton
            label="Look again"
            busy={busy}
            onClick={() => {
              setBusy(true);
              setTimeout(() => setBusy(false), 1500);
            }}
          >
            <RefreshCwIcon />
          </IconButton>
        </span>
      </div>
      {/* List rows */}
      <div className="flex flex-col rounded-lg bg-muted/40 p-1">
        {[0, 1].map((row) => (
          <div
            key={row}
            className="flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted/60"
          >
            <Bar className="w-28 bg-foreground/15" />
            <span className="ml-auto flex items-center gap-0.5">
              <IconButton label="Edit">
                <PencilIcon />
              </IconButton>
              <IconButton label="Delete" danger disabled={row === 1}>
                <Trash2Icon />
              </IconButton>
            </span>
          </div>
        ))}
      </div>
      {/* Next to a field */}
      <div className="flex items-center gap-2">
        <span className="h-8 flex-1 rounded-md border border-input" />
        <IconButton label="Copy" variant="outline">
          <CopyIcon />
        </IconButton>
        <IconButton label="Upload" variant="outline">
          <UploadIcon />
        </IconButton>
      </div>
      {/* On a card */}
      <div className="relative h-24 w-40 rounded-lg bg-muted/40">
        <span className="absolute top-1 right-1">
          <IconButton label="Remove" danger>
            <XIcon />
          </IconButton>
        </span>
        <Bar className="absolute bottom-3 left-3 w-16 bg-foreground/15" />
      </div>
    </div>
  );
}

const FIXTURE: FolderItem[] = [
  { path: "/home/you/Projects/notes", label: "notes", count: 4 },
  {
    path: "/home/you/.claude/skills",
    label: "Claude",
    group: "Agents",
    count: 14,
    badges: ["Built in"],
  },
  {
    path: "/home/you/.codex/skills",
    label: "Codex",
    group: "Agents",
    count: 10,
    badges: ["Read only", "Synced"],
    active: false,
  },
  {
    path: "/home/you/old/skills",
    label: "old",
    exists: false,
    group: "Other",
    active: false,
  },
];

const named = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

export function FoldersExample() {
  const [folders, setFolders] = useState(FIXTURE);
  return (
    <Page>
      <Section
        foldId="gallery-folders"
        title="Folders"
        count={`${folders.filter((f) => f.active !== false).length} of ${folders.length}`}
        actions={
          <>
            <IconButton
              label="Restore removed"
              onClick={() => setFolders(FIXTURE)}
            >
              <RotateCcwIcon />
            </IconButton>
            <IconButton label="Refresh">
              <RefreshCwIcon />
            </IconButton>
          </>
        }
      >
        <Folders
          folders={folders}
          countLabel="skills found"
          onSwitch={(path, on) =>
            setFolders(
              folders.map((f) => (f.path === path ? { ...f, active: on } : f)),
            )
          }
          onSwitchGroup={(group, on) =>
            setFolders(
              folders.map((f) =>
                f.group === group ? { ...f, active: on } : f,
              ),
            )
          }
          onAdd={(added) =>
            setFolders([
              ...folders,
              ...added.map((path) => ({ path, label: named(path) })),
            ])
          }
          onRemove={(path) =>
            setFolders(folders.filter((f) => f.path !== path))
          }
          chooser={({ open, onClose, onChoose }) => (
            <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
              <DialogContent className="max-w-sm">
                <DialogHeader>
                  <DialogTitle>Choose a folder</DialogTitle>
                </DialogHeader>
                {["/home/you/Documents", "/home/you/Projects/app"].map(
                  (path) => (
                    <Button
                      key={path}
                      variant="ghost"
                      className="justify-start font-mono text-xs"
                      onClick={() => onChoose([path])}
                    >
                      {path}
                    </Button>
                  ),
                )}
              </DialogContent>
            </Dialog>
          )}
        />
      </Section>
    </Page>
  );
}

export function ListRowExample() {
  const [on, setOn] = useState(true);
  return (
    <Page>
      <div className="flex flex-col">
        <ListRow
          icon={<BotIcon />}
          title="Reviewer"
          meta="reviewer"
          status={<Chip>Built in</Chip>}
          switchProps={{
            checked: true,
            onChange: () => undefined,
            label: "Reviewer",
          }}
        />
        <ListRow
          icon={<FileTextIcon />}
          title="Release notes"
          meta="release-notes"
          status={<Chip tone="accent">Project</Chip>}
          actions={
            <IconButton label="Remove">
              <Trash2Icon />
            </IconButton>
          }
          switchProps={{ checked: on, onChange: setOn, label: "Release notes" }}
          label="Release notes details"
          muted={!on}
        >
          <CopyBlock
            label="Release notes text"
            text={
              "Write the notes from the commits since the last tag.\nGroup them by area."
            }
          />
        </ListRow>
      </div>
    </Page>
  );
}

export function SwitchGroupExample() {
  const [tools, setTools] = useState({
    read: true,
    write: false,
    search: true,
  });
  const all = Object.entries(tools);
  const props = {
    title: "Files",
    on: all.filter(([, v]) => v).length,
    of: all.length,
    switchLabel: "All file tools",
    onToggle: (value: boolean) =>
      setTools({ read: value, write: value, search: value }),
  };
  return (
    <Page>
      <SwitchGroup id="gallery-fold-group" icon={<FileTextIcon />} {...props}>
        {all.map(([name, value]) => (
          <ListRow
            key={name}
            indent={1}
            title={name}
            meta={`files.${name}`}
            muted={!value}
            switchProps={{
              checked: value,
              onChange: (next) => setTools({ ...tools, [name]: next }),
              label: name,
            }}
          />
        ))}
      </SwitchGroup>
    </Page>
  );
}

export function PageBarExample() {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"names" | "descriptions" | "code">("names");
  return (
    <Page>
      <PageBar count={12} countLabel="12 skills">
        <FilterBox value={query} onChange={setQuery} label="Filter skills" />
        <SegmentedControl
          iconOnly
          label="What a row shows"
          value={view}
          onChange={setView}
          options={[
            { value: "names", label: "Names only", icon: <ListIcon /> },
            {
              value: "descriptions",
              label: "Names with descriptions",
              icon: <AlignLeftIcon />,
            },
            { value: "code", label: "Schema first", icon: <CodeIcon /> },
          ]}
        />
        <IconButton label="Refresh">
          <RefreshCwIcon />
        </IconButton>
      </PageBar>
    </Page>
  );
}

const SWATCHES = [
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#dc2626",
  "#ea580c",
  "#16a34a",
  "#0d9488",
];

export function PickersExample() {
  const [color, setColor] = useState<string | undefined>(SWATCHES[0]);
  const [glyph, setGlyph] = useState<string | undefined>("bot");
  return (
    <Page>
      <PickerGroup label="Colour" value={color} onChange={setColor}>
        {SWATCHES.map((swatch) => (
          <ColorChoice
            key={swatch}
            value={swatch}
            name={swatch}
            color={swatch}
            chosen={swatch === color}
          />
        ))}
      </PickerGroup>
      <PickerGroup label="Symbol" value={glyph} onChange={setGlyph}>
        <GlyphChoice value="bot" name="Bot" chosen={glyph === "bot"}>
          <BotIcon className="size-4" />
        </GlyphChoice>
        <GlyphChoice value="wrench" name="Wrench" chosen={glyph === "wrench"}>
          <WrenchIcon className="size-4" />
        </GlyphChoice>
      </PickerGroup>
    </Page>
  );
}

export function PageHeaderExample() {
  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="rounded-lg bg-muted/30">
        <PageHeader
          trail={["Preferences", "Appearance"]}
          actions={
            <IconButton label="Reset this page to defaults">
              <RotateCcwIcon />
            </IconButton>
          }
        />
      </div>
      <div className="rounded-lg bg-muted/30">
        <PageHeader
          trail={[
            <>
              <FolderIcon />
              Workstation
            </>,
          ]}
          actions={
            <>
              <IconButton label="New conversation">
                <SquarePenIcon />
              </IconButton>
              <IconButton label="Delete project" danger>
                <Trash2Icon />
              </IconButton>
            </>
          }
        />
      </div>
    </div>
  );
}

export function PanelHeaderExample() {
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-6 p-6">
      <div className="rounded-lg bg-muted/30">
        <PanelHeader
          title="Open"
          actions={
            <IconButton label="Close">
              <XIcon />
            </IconButton>
          }
        />
      </div>
      <div className="rounded-lg bg-muted/30">
        <PanelHeader
          title="Files"
          onBack={() => undefined}
          actions={
            <IconButton label="Close">
              <XIcon />
            </IconButton>
          }
        />
      </div>
    </div>
  );
}

export function SegmentedControlExample() {
  const [mode, setMode] = useState<"system" | "light" | "dark">("system");
  const [motion, setMotion] = useState<"full" | "reduced">("full");
  const [when, setWhen] = useState<"repeat" | "once">("repeat");
  const [view, setView] = useState<"form" | "file">("form");
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 p-6">
      {/* With icons */}
      <SegmentedControl
        label="Light or dark"
        value={mode}
        onChange={setMode}
        options={[
          { value: "system", label: "System", icon: <MonitorIcon /> },
          { value: "light", label: "Light", icon: <SunIcon /> },
          { value: "dark", label: "Dark", icon: <MoonIcon /> },
        ]}
      />
      {/* In a settings row */}
      <div className="flex h-14 items-center gap-2 rounded-lg bg-muted/40 px-3">
        <Bar className="w-24 bg-foreground/15" />
        <span className="ml-auto">
          <SegmentedControl
            label="Animations"
            value={motion}
            onChange={setMotion}
            options={[
              { value: "full", label: "Full" },
              { value: "reduced", label: "Reduced" },
            ]}
          />
        </span>
      </div>
      {/* Full width, in a form */}
      <SegmentedControl
        label="Schedule"
        fullWidth
        value={when}
        onChange={setWhen}
        options={[
          { value: "repeat", label: "Repeat", icon: <RefreshCwIcon /> },
          { value: "once", label: "Once", icon: <ClockIcon /> },
        ]}
      />
      {/* Icons only, as a view switch */}
      <SegmentedControl
        iconOnly
        label="Editor view"
        value={view}
        onChange={setView}
        options={[
          { value: "form", label: "Form", icon: <SlidersHorizontalIcon /> },
          { value: "file", label: "Raw file", icon: <CodeIcon /> },
        ]}
      />
    </div>
  );
}
export function DialogShellExample() {
  const [open, setOpen] = useState(false);
  return (
    <Page center>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open
      </Button>
      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        size="md"
        title="Rename project"
        submitLabel="Save"
        onSubmit={() => setOpen(false)}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="dialog-shell-name">Name</Label>
          <Input id="dialog-shell-name" defaultValue="Workstation" />
        </div>
      </DialogShell>
    </Page>
  );
}

export function PopoverCardExample() {
  return (
    <Page center>
      <Popover>
        <PopoverTrigger render={<Button variant="outline" />}>
          Open
        </PopoverTrigger>
        <PopoverCard
          mode="card"
          title="Model"
          actions={
            <IconButton label="Reset">
              <RotateCcwIcon />
            </IconButton>
          }
        >
          <SegmentedControl
            label="Thinking"
            value="medium"
            onChange={() => undefined}
            options={[
              { value: "low", label: "Low" },
              { value: "medium", label: "Medium" },
              { value: "high", label: "High" },
            ]}
          />
        </PopoverCard>
      </Popover>
    </Page>
  );
}

export function HintExample() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 p-6">
      {/* On a badge, with a key */}
      <Hint
        label="Show all commands"
        shortcut="Ctrl+K"
        render={<Badge variant="secondary" className="self-start" />}
      >
        Commands
      </Hint>
      {/* On a truncated path in a row */}
      <div className="flex h-8 items-center gap-2 rounded-lg bg-muted/40 px-3">
        <Bar className="w-20 bg-foreground/15" />
        <Hint
          label="~/Projects/workstation/apps/web/src/features"
          render={
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" />
          }
        >
          ~/Projects/workstation/apps/web/src/features
        </Hint>
      </div>
      {/* Several lines */}
      <Hint
        label={"main\n3 commits not pushed\n1 to pull"}
        render={
          <span className="self-start rounded-full bg-muted/60 px-2.5 py-0.5 text-xs" />
        }
      >
        main
      </Hint>
    </div>
  );
}

const STATUSES = [
  "working",
  "waiting",
  "failed",
  "new",
  "stopped",
  "done",
  "awake",
  "asleep",
] as const;

export function StatusIconExample() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 p-6">
      {/* Icon and dot, every state */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-4">
          {STATUSES.map((status) => (
            <StatusIcon key={status} status={status} />
          ))}
        </div>
        <div className="flex items-center gap-4">
          {STATUSES.map((status) => (
            <StatusIcon key={status} status={status} dot />
          ))}
        </div>
      </div>
      {/* Sidebar rows: icon */}
      <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-1.5">
        {(["working", "waiting", "new"] as const).map((status, index) => (
          <div key={status} className="flex h-8 items-center gap-2 px-2">
            <StatusIcon status={status} />
            <Bar
              className={
                index === 1 ? "w-28 bg-foreground/15" : "w-40 bg-foreground/15"
              }
            />
          </div>
        ))}
      </div>
      {/* Tabs and chips: dot */}
      <div className="flex items-center gap-1.5">
        {(["working", "failed", "done"] as const).map((status) => (
          <span
            key={status}
            className="flex h-7 items-center gap-1.5 rounded-full bg-muted/60 px-2.5"
          >
            <StatusIcon status={status} dot />
            <Bar className="w-14 bg-foreground/15" />
          </span>
        ))}
      </div>
      {/* Connection light on a machine */}
      <div className="flex items-center gap-4">
        {(["success", "warning", "danger", "quiet"] as const).map((tone) => (
          <span
            key={tone}
            className="relative grid size-8 place-items-center rounded-md bg-muted"
          >
            <LaptopIcon className="size-4" />
            <StatusDot
              tone={tone}
              pulse={tone === "warning" || tone === "danger"}
              className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full bg-background"
            />
          </span>
        ))}
      </div>
    </div>
  );
}
export function FilterBoxExample() {
  const [filter, setFilter] = useState("");
  return (
    <Page center>
      <FilterBox value={filter} onChange={setFilter} label="Filter" />
    </Page>
  );
}

export function ChipExample() {
  return (
    <Page center>
      <div className="flex flex-wrap items-center gap-1.5">
        <Chip>Built in</Chip>
        <Chip tone="accent">Project</Chip>
        <Chip tone="success">clean</Chip>
        <Chip tone="warning">3 changed</Chip>
        <Chip tone="danger" hint="The file could not be read">
          Broken
        </Chip>
        <Chip>
          <GitBranchIcon />
          main
        </Chip>
      </div>
    </Page>
  );
}

export function CopyBlockExample() {
  return (
    <Page>
      <CopyBlock
        label="Prompt"
        text={
          "Write the notes from the commits since the last tag.\nGroup them by area."
        }
      />
    </Page>
  );
}

export function EmptyStateExample() {
  return (
    <div className="grid gap-6 p-6 sm:grid-cols-2">
      <div className="flex min-h-60 flex-col rounded-lg bg-muted/30">
        <EmptyState
          icon={<MessageSquareIcon />}
          title="No conversation open"
          action={
            <Button size="sm" variant="outline">
              <PlusIcon />
              New
            </Button>
          }
        />
      </div>
      <div className="self-start rounded-lg bg-muted/30">
        <EmptyState size="tile" icon={<InboxIcon />} title="Nothing here" />
      </div>
    </div>
  );
}

export function SectionExample() {
  return (
    <Page>
      <Section
        title="Context"
        line="How much of the model's window a conversation uses."
        badge={<ComingSoonBadge about="Per-project limits." />}
        actions={
          <IconButton label="Reset this section">
            <RotateCcwIcon />
          </IconButton>
        }
      >
        <div className="flex flex-col gap-2">
          <Bar className="w-3/4" />
          <Bar className="w-1/2" />
        </div>
      </Section>
      <Section
        title="Folders"
        foldId="gallery-section"
        count="2 of 3"
        countLabel="Folders that are read"
        actions={
          <IconButton label="Add a folder">
            <PlusIcon />
          </IconButton>
        }
      >
        <div className="flex flex-col gap-2">
          <Bar className="w-2/3" />
          <Bar className="w-1/3" />
        </div>
      </Section>
    </Page>
  );
}

export function SettingsRowExample() {
  const [on, setOn] = useState(true);
  return (
    <Page>
      <SettingsGroup>
        <SettingsRow
          label="Summarize automatically"
          hint="Older messages become a summary when the context fills up"
        >
          <Switch
            aria-label="Summarize automatically"
            checked={on}
            onCheckedChange={setOn}
          />
        </SettingsRow>
        <SettingsRow
          label="Retries"
          hint="How often a failed request is tried again"
          badges={<RecommendedMark>Recommended</RecommendedMark>}
        >
          <SettingSelect
            label="Retries"
            value="3"
            onChange={() => undefined}
            items={[
              { value: "0", label: "None" },
              { value: "3", label: "3" },
            ]}
          />
        </SettingsRow>
        <ComingSoonRow
          label="Voice dictation"
          hint="Speak instead of typing"
          about="Local speech to text, or a cloud service with your own key."
          preview={
            <SegmentedControl
              label="Voice dictation engine"
              value="local"
              options={[
                { value: "local", label: "Local" },
                { value: "cloud", label: "Cloud" },
              ]}
              onChange={() => undefined}
            />
          }
        />
      </SettingsGroup>
    </Page>
  );
}

export function StepSliderExample() {
  const [limit, setLimit] = useState("200000");
  const [at, setAt] = useState("85");
  return (
    <Page>
      <SettingsGroup>
        <SettingsRow label="Context limit" wide>
          <StepSlider
            label="Context limit"
            steps={CONTEXT_STEPS}
            value={limit}
            onChange={setLimit}
            recommended={["200000"]}
            ticks={["64000", "200000", "1000000"]}
          />
        </SettingsRow>
        <SettingsRow label="Summarize at" wide>
          <StepSlider
            label="Summarize at"
            steps={["50", "60", "70", "80", "85", "90", "95"].map((value) => ({
              value,
              label: `${value}%`,
            }))}
            value={at}
            onChange={setAt}
            recommended={["80", "85", "90"]}
            recommendedText="Recommended: 80–90%"
          />
        </SettingsRow>
      </SettingsGroup>
    </Page>
  );
}

const SAMPLE_FONTS = [
  { id: "sans", name: "System sans", family: "ui-sans-serif, system-ui" },
  { id: "serif", name: "System serif", family: "ui-serif, Georgia, serif" },
  { id: "mono", name: "System mono", family: "ui-monospace, monospace" },
];

export function ChoiceCardExample() {
  const [chosen, setChosen] = useState("sans");
  return (
    <Page>
      <ChoiceGrid label="Font" min={160}>
        {SAMPLE_FONTS.map((font) => (
          <ChoiceCard
            key={font.id}
            name={font.name}
            chosen={chosen === font.id}
            onChoose={() => setChosen(font.id)}
            preview={
              <span className="text-2xl" style={{ fontFamily: font.family }}>
                Aa
              </span>
            }
          />
        ))}
      </ChoiceGrid>
    </Page>
  );
}
