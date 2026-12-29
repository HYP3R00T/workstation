// One example for each gallery entry: only the component, with fixture props and just enough state to be tried. No
// captions, notes or extra switches around it. Nothing here talks to Core.

import {
  Badge,
  Button,
  CHOSEN_ROW,
  ChoiceCard,
  ChoiceGrid,
  ChosenDot,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  ColorChoice,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogShell,
  DialogTitle,
  ErrorLine,
  FilterBox,
  type FolderItem,
  Folders,
  GlyphChoice,
  Hint,
  IconButton,
  InfoTip,
  Input,
  Label,
  ListRow,
  Onboarding,
  PageHeader,
  PanelHeader,
  PickerGroup,
  RecommendedMark,
  Section,
  Segmented,
  SettingSelect,
  SettingsGroup,
  SettingsRow,
  StatusDot,
  StatusIcon,
  Switch,
  SwitchGroup,
  ToggleGroup,
  ToggleGroupItem,
  toast,
  useOnboardingStep,
} from "@workstation/ui";
import {
  BotIcon,
  CopyIcon,
  FileTextIcon,
  FolderIcon,
  LaptopIcon,
  PanelRightIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquarePenIcon,
  Trash2Icon,
  UploadIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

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
          <IconButton label="Show the projects" shortcut="Ctrl+B" side="bottom">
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
        count={`${folders.filter((f) => f.active !== false).length}/${folders.length}`}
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

const RELEASE_NOTES =
  "Write the notes from the commits since the last tag.\nGroup them by area.";

export function ListRowExample() {
  const [on, setOn] = useState(true);
  return (
    <Page>
      <div className="flex flex-col">
        <ListRow
          icon={<BotIcon />}
          title="Reviewer"
          meta="reviewer"
          status={<Badge variant="secondary">Built in</Badge>}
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
          status={<Badge variant="outline">Project</Badge>}
          actions={
            <IconButton label="Remove">
              <Trash2Icon />
            </IconButton>
          }
          switchProps={{ checked: on, onChange: setOn, label: "Release notes" }}
          label="Release notes details"
          muted={!on}
        >
          <CodeBlock size="sm" aria-label="Release notes text">
            <CodeBlockActions>
              <CodeBlockCopyButton
                value={RELEASE_NOTES}
                aria-label="Copy release notes text"
              />
            </CodeBlockActions>
            <CodeBlockContent wrap className="text-xs">
              {RELEASE_NOTES}
            </CodeBlockContent>
          </CodeBlock>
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

export function ChosenDotExample() {
  return (
    <ul className="w-56 p-6 text-sm">
      <li className={`flex items-center justify-between ${CHOSEN_ROW}`}>
        Keep them queued
        <ChosenDot label="Chosen" />
      </li>
      <li>Go on with them</li>
    </ul>
  );
}

export function RecommendedMarkExample() {
  return (
    <div className="flex items-center gap-6 p-6 text-sm font-medium">
      <span className="flex items-center gap-2">
        200K tokens
        <RecommendedMark />
      </span>
      <span className="flex items-center gap-2">
        85%
        <RecommendedMark label="Recommended: 80–90%" />
      </span>
    </div>
  );
}

export function InfoTipExample() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 p-6">
      {/* Beside a heading, in place of a paragraph under it */}
      <div className="flex items-center gap-1">
        <h3 className="text-sm font-medium">What every agent is told</h3>
        <InfoTip label="About this list">
          Every conversation reads this first.
        </InfoTip>
      </div>
      {/* An unbroken value inside the card */}
      <div className="flex items-center gap-1">
        <span className="text-sm">Long value</span>
        <InfoTip label="About the long value">
          {"/a-very-long-folder-name".repeat(12)}
        </InfoTip>
      </div>
      {/* With a title of its own */}
      <div className="flex items-center gap-1">
        <span className="text-sm">Admin mode</span>
        <InfoTip label="About Admin mode" title="Admin mode">
          How far the coordinator may change Workstation.
        </InfoTip>
      </div>
    </div>
  );
}

export function FilterBoxExample() {
  const [filter, setFilter] = useState("git");
  return (
    <div className="flex justify-center p-6">
      <FilterBox label="Filter examples" value={filter} onChange={setFilter} />
    </div>
  );
}

export function SegmentedExample() {
  const [value, setValue] = useState<"day" | "week">("day");
  return (
    <div className="flex justify-center p-6">
      <Segmented
        label="Range"
        value={value}
        options={[
          { value: "day", label: "Day", hint: "Today only" },
          { value: "week", label: "Week" },
        ]}
        onChange={setValue}
      />
    </div>
  );
}

export function ErrorLineExample() {
  return (
    <div className="flex justify-center p-6">
      <ErrorLine>Core did not answer. Is it running?</ErrorLine>
    </div>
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
          whenCut
          render={
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" />
          }
        >
          ~/Projects/workstation/apps/web/src/features
        </Hint>
      </div>
      {/* An unbroken path, including multiple folders and a shortcut */}
      <Hint
        label={`${"/a-very-long-folder-name".repeat(12)}\n/another/folder`}
        shortcut="Ctrl+K"
        render={
          <span className="self-start rounded-full bg-muted/60 px-2.5 py-0.5 text-xs" />
        }
      >
        Long paths
      </Hint>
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
  "parked",
  "queued",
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
export function SectionExample() {
  return (
    <Page>
      <Section
        title="Context"
        line="How much of the model's window a conversation uses."
        badge={<Badge variant="secondary">New</Badge>}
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
        count="2/3"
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
          info="Older messages become a summary when the context fills up"
        >
          <Switch
            aria-label="Summarize automatically"
            checked={on}
            onCheckedChange={setOn}
          />
        </SettingsRow>
        <SettingsRow
          label="Retries"
          info="How often a failed request is tried again"
          badges={<RecommendedMark />}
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

/** A step's body that keeps Continue off until a name is typed. */
function SampleNameStep() {
  const [name, setName] = useState("");
  useOnboardingStep({ ready: name.trim() !== "" });
  return (
    <Input
      aria-label="Your name"
      value={name}
      placeholder="Your first name"
      onChange={(event) => setName(event.target.value)}
    />
  );
}

export function OnboardingExample() {
  const [round, setRound] = useState(0);
  return (
    <div className="relative h-[30rem] overflow-hidden">
      <Onboarding
        key={round}
        className="absolute"
        onFinish={() => setRound(round + 1)}
        onSkipAll={() => setRound(round + 1)}
        aside={({ at, steps }) => (
          <div className="grid h-full place-items-center text-sm text-muted-foreground">
            {steps[at]?.label}
          </div>
        )}
        steps={[
          {
            id: "name",
            label: "Your name",
            title: "What should we call you?",
            body: <SampleNameStep />,
          },
          {
            id: "theme",
            label: "The look",
            title: "Make it yours.",
            line: "One short line, when it helps.",
            info: "Longer explanations go behind this button.",
            optional: true,
            body: (
              <ToggleGroup
                variant="segmented"
                aria-label="Light or dark"
                defaultValue={["system"]}
                className="self-start"
              >
                <ToggleGroupItem value="system">System</ToggleGroupItem>
                <ToggleGroupItem value="light">Light</ToggleGroupItem>
                <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
              </ToggleGroup>
            ),
          },
          {
            id: "hidden",
            label: "Left out",
            title: "Left out",
            when: false,
            body: null,
          },
        ]}
      />
    </div>
  );
}

export function ToastExample() {
  return (
    <div className="flex flex-wrap gap-2 p-6">
      <Button
        variant="outline"
        onClick={() =>
          toast.add({
            type: "success",
            title: "Tidy the photo folder",
            description: "Finished.",
            actionProps: { children: "Open" },
          })
        }
      >
        Finished
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.add({
            type: "warning",
            title: "Plan the week",
            description: "Waiting for your answer.",
            timeout: 0,
            actionProps: { children: "Open" },
          })
        }
      >
        Question
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.add({
            type: "info",
            title: "Workstation was updated",
            description: "Restart the desktop app to finish.",
            timeout: 0,
            actionProps: { children: "Restart" },
          })
        }
      >
        New version
      </Button>
    </div>
  );
}
