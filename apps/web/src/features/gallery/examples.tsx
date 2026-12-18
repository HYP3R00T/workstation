// One example for each gallery entry: the component with fixture props and just enough state to be tried. Nothing here
// talks to Core, so every example also works in any project that imports the components.

import {
  AvatarButton,
  Badge,
  Button,
  Chip,
  ChoiceCard,
  ChoiceGrid,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ColorChoice,
  ComingSoonBadge,
  ComingSoonRow,
  ControlButton,
  cn,
  DataCard,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogShell,
  type DialogShellSize,
  DialogTitle,
  FilterBox,
  FilterHeader,
  type FolderItem,
  Folders,
  FoldGroup,
  FoldRow,
  FoldSection,
  GlyphChoice,
  Hint,
  IconChoice,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Kbd,
  KindMark,
  Label,
  ListRow,
  PageBar,
  PageHeader,
  PageSection,
  PageShell,
  type PageWidthPreset,
  PickerGroup,
  Popover,
  PopoverCard,
  PopoverTrigger,
  ReadBlock,
  RecommendedMark,
  RowAction,
  Section,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingSelect,
  SettingsGroup,
  SettingsItem,
  SettingsRow,
  SettingsSection,
  Skeleton,
  Slider,
  Spinner,
  STATUS,
  type Status,
  StatusIcon,
  StepSlider,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  WorkspaceChrome,
} from "@workstation/ui";
import {
  AlignLeftIcon,
  BotIcon,
  ChevronRightIcon,
  ClockIcon,
  CodeIcon,
  CopyIcon,
  FileTextIcon,
  FolderPlusIcon,
  LayoutGridIcon,
  ListIcon,
  MessagesSquareIcon,
  MonitorIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  WrenchIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

/** The settings parts, as Preferences pages build with them. */
const CONTEXT_STEPS = [
  { value: "64000", label: "64K" },
  { value: "128000", label: "128K" },
  { value: "200000", label: "200K" },
  { value: "400000", label: "400K" },
  { value: "1000000", label: "1M" },
  { value: "0", label: "Whole window" },
];

/** Examples sit on the page's own surface and keep to its width, as on a real page. */
function Page({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-6 p-4">{children}</div>;
}

/** A small caption over one variant of an example. */
function Case({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="px-2 text-xs text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

export function ControlButtonExample() {
  const [saved, setSaved] = useState(0);
  return (
    <Page>
      <Case label="A plain icon Button: the name and the tooltip are yours to remember, at every use">
        <div className="flex gap-1 px-2">
          <Button variant="ghost" size="icon-sm" aria-label="Save">
            <SaveIcon />
          </Button>
        </div>
      </Case>
      <Case label="ControlButton: the label is required, shown as a tooltip with the key beside it">
        <div className="flex gap-1 px-2">
          <ControlButton label="Edit" shortcut="E">
            <PencilIcon />
          </ControlButton>
          <ControlButton
            label="Save"
            shortcut="Ctrl+S"
            onClick={() => setSaved(saved + 1)}
          >
            <SaveIcon />
          </ControlButton>
          <ControlButton label="Delete (not allowed here)" disabled>
            <Trash2Icon />
          </ControlButton>
        </div>
      </Case>
      <p className="px-2 text-xs text-muted-foreground">
        Saved {saved} {saved === 1 ? "time" : "times"}.
      </p>
    </Page>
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
      <FoldSection
        id="gallery-folders"
        title="Folders"
        count={`${folders.filter((f) => f.active !== false).length} of ${folders.length}`}
        actions={
          <>
            <ControlButton
              label="Restore removed"
              onClick={() => setFolders(FIXTURE)}
            >
              <RotateCcwIcon />
            </ControlButton>
            <ControlButton label="Refresh">
              <RefreshCwIcon />
            </ControlButton>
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
      </FoldSection>
    </Page>
  );
}

export function RowsExample() {
  const [on, setOn] = useState(true);
  return (
    <Page>
      <Section
        title="Agents"
        count="2 of 3 on"
        actions={
          <ControlButton label="New agent">
            <FolderPlusIcon />
          </ControlButton>
        }
      >
        <FoldRow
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
        <FoldRow
          icon={<FileTextIcon />}
          title="Release notes"
          meta="release-notes"
          status={<Chip tone="accent">Project</Chip>}
          trailing={<KindMark kind="edit" />}
          actions={
            <ControlButton label="Remove">
              <Trash2Icon />
            </ControlButton>
          }
          switchProps={{ checked: on, onChange: setOn, label: "Release notes" }}
          label="Release notes details"
          muted={!on}
        >
          <ReadBlock
            label="Release notes text"
            text={
              "Write the notes from the commits since the last tag.\nGroup them by area."
            }
          />
        </FoldRow>
        <FoldRow
          icon={<WrenchIcon />}
          title="Not openable"
          meta="plain-row"
          status={<Chip tone="danger">Cannot run here</Chip>}
          trailing={<KindMark kind="view" />}
        />
      </Section>
    </Page>
  );
}

export function FoldGroupExample() {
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
      <Case label="A group of rows, each one level in">
        <FoldGroup id="gallery-fold-group" icon={<FileTextIcon />} {...props}>
          {all.map(([name, value]) => (
            <FoldRow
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
        </FoldGroup>
      </Case>
    </Page>
  );
}

export function PageControlsExample() {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"names" | "descriptions" | "code">("names");
  return (
    <Page>
      <PageBar count={12} countLabel="12 skills">
        <FilterBox value={query} onChange={setQuery} label="Filter skills" />
        <IconChoice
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
        <ControlButton label="Refresh">
          <RefreshCwIcon />
        </ControlButton>
      </PageBar>
    </Page>
  );
}

export function SettingsRowExample() {
  const [value, setValue] = useState("compact");
  return (
    <Page>
      <div>
        <SettingsRow label="Density" hint="How much room a list row takes.">
          <SettingSelect
            label="Density"
            value={value}
            onChange={setValue}
            items={[
              { value: "compact", label: "Compact" },
              { value: "roomy", label: "Roomy" },
            ]}
          />
        </SettingsRow>
        <SettingsRow label="Name">
          <Input aria-label="Name" defaultValue="Workstation" className="h-8" />
        </SettingsRow>
      </div>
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

export function PageShellExample() {
  const [width, setWidth] = useState<PageWidthPreset>("narrow");
  return (
    <div className="h-[380px] overflow-hidden rounded-lg border border-border">
      <PageShell
        width={width}
        header={
          <PageHeader
            icon={<SlidersHorizontalIcon />}
            title="Unified Page Header"
            actions={
              <>
                <Badge variant="secondary">
                  <MonitorIcon />
                  This computer
                </Badge>
                <ControlButton label="Reset to defaults">
                  <RotateCcwIcon />
                </ControlButton>
              </>
            }
          />
        }
      >
        <PageSection
          title="Grouped settings"
          description="1px-bordered surface with hairline dividers between rows."
        >
          <SettingsGroup>
            <SettingsItem
              title="Page width"
              description="Constrains content width across settings and feature pages."
            >
              <SegmentedControl
                label="Page width"
                size="sm"
                value={width}
                onChange={setWidth}
                options={[
                  { value: "narrow", label: "Narrow" },
                  { value: "medium", label: "Medium" },
                  { value: "wide", label: "Wide" },
                ]}
              />
            </SettingsItem>
            <SettingsItem
              title="Compact density"
              description="Reduces vertical padding in list views and sidebars."
            >
              <Switch size="sm" defaultChecked />
            </SettingsItem>
          </SettingsGroup>
        </PageSection>
      </PageShell>
    </div>
  );
}

export function ListRowExample() {
  const [selected, setSelected] = useState("alpha");
  const [animated, setAnimated] = useState(true);
  const [enabled, setEnabled] = useState<Record<string, boolean>>({
    alpha: true,
    beta: false,
    gamma: true,
  });
  const rows = [
    {
      id: "alpha",
      title: "Codebase Search",
      subtitle: "Direct switch stays aligned; Edit and Delete reveal on hover",
      badge: "Built-in",
    },
    {
      id: "beta",
      title: "Web Fetch",
      subtitle: "Hover or focus this row to reveal secondary actions",
    },
    {
      id: "gamma",
      title: "Custom Runner",
      subtitle: "Selected state uses a raised fill without shifting controls",
      badge: "Local",
    },
  ];
  return (
    <Page>
      <div className="flex items-center justify-between px-2">
        <span className="text-xs text-muted-foreground">
          Hover a row to reveal Edit / Delete; Switches stay aligned.
        </span>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            size="sm"
            aria-label="Animated"
            checked={animated}
            onCheckedChange={setAnimated}
          />
          <span>Animated</span>
        </div>
      </div>
      <div className="flex flex-col gap-0.5">
        {rows.map((row) => (
          <ListRow
            key={row.id}
            icon={<WrenchIcon />}
            title={row.title}
            subtitle={row.subtitle}
            selected={selected === row.id}
            animated={animated}
            onClick={() => setSelected(row.id)}
            badges={
              row.badge === undefined ? null : (
                <Badge variant="secondary">{row.badge}</Badge>
              )
            }
            hoverActions={
              <>
                <RowAction label={`Copy ${row.title}`}>
                  <CopyIcon />
                </RowAction>
                <RowAction label={`Edit ${row.title}`}>
                  <PencilIcon />
                </RowAction>
                <RowAction label={`Delete ${row.title}`} destructive>
                  <Trash2Icon />
                </RowAction>
              </>
            }
            actions={
              <Switch
                size="sm"
                aria-label={`Toggle ${row.title}`}
                checked={enabled[row.id] ?? false}
                onCheckedChange={(next) =>
                  setEnabled((prev) => ({ ...prev, [row.id]: next }))
                }
              />
            }
          />
        ))}
      </div>
    </Page>
  );
}

export function SegmentedControlExample() {
  const [theme, setTheme] = useState<"system" | "light" | "dark">("system");
  const [tone, setTone] = useState<"default" | "concise" | "friendly">(
    "default",
  );
  const [when, setWhen] = useState<"repeat" | "once">("repeat");
  const [animated, setAnimated] = useState(true);
  return (
    <Page>
      <div className="flex items-center justify-end">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            size="sm"
            aria-label="Animated"
            checked={animated}
            onCheckedChange={setAnimated}
          />
          <span>Animated</span>
        </div>
      </div>
      <Case label="Inline segmented bar (md)">
        <SegmentedControl
          label="Appearance"
          value={theme}
          onChange={setTheme}
          animated={animated}
          options={[
            { value: "system", label: "Same as system" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
        />
      </Case>
      <Case label="Compact segmented bar (sm)">
        <SegmentedControl
          label="Tone"
          size="sm"
          value={tone}
          onChange={setTone}
          animated={animated}
          options={[
            { value: "default", label: "Default" },
            { value: "concise", label: "Concise" },
            { value: "friendly", label: "Friendly" },
          ]}
        />
      </Case>
      <Case label="Full-width form segmented bar with icons">
        <SegmentedControl
          label="Schedule mode"
          fullWidth
          value={when}
          onChange={setWhen}
          animated={animated}
          options={[
            { value: "repeat", label: "Repeat", icon: <RefreshCwIcon /> },
            { value: "once", label: "Once", icon: <ClockIcon /> },
          ]}
        />
      </Case>
    </Page>
  );
}

export function DialogShellExample() {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState<DialogShellSize>("md");
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  return (
    <Page>
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          label="Dialog size"
          size="sm"
          value={size}
          onChange={setSize}
          options={[
            { value: "sm", label: "sm" },
            { value: "md", label: "md" },
            { value: "lg", label: "lg" },
            { value: "xl", label: "xl" },
          ]}
        />
        <Button onClick={() => setOpen(true)}>Open DialogShell</Button>
      </div>
      <DialogShell
        open={open}
        onClose={() => {
          setOpen(false);
          setError(undefined);
        }}
        size={size}
        title="Edit item"
        description="Unified header, scrollable body, sticky footer, and inline error slot."
        submitLabel="Save"
        submitDisabled={name.trim() === ""}
        error={error}
        onSubmit={() => {
          if (name.trim().length < 3) {
            setError("Name must be at least 3 characters.");
            return;
          }
          setError(undefined);
          setOpen(false);
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="dialog-shell-name">Name</Label>
          <Input
            id="dialog-shell-name"
            value={name}
            placeholder="Type at least 3 characters"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="dialog-shell-notes">Notes</Label>
          <Textarea
            id="dialog-shell-notes"
            rows={3}
            placeholder="Consistent 1px border across inputs and textareas"
          />
        </div>
      </DialogShell>
    </Page>
  );
}

export function PopoverCardExample() {
  return (
    <Page>
      <div className="flex flex-wrap gap-3">
        <Popover>
          <PopoverTrigger render={<Button variant="outline" />}>
            Card Popover (p-3)
          </PopoverTrigger>
          <PopoverCard
            mode="card"
            title="Model settings"
            actions={
              <ControlButton label="Reset">
                <RotateCcwIcon />
              </ControlButton>
            }
          >
            <p className="text-xs text-muted-foreground">
              Rich controls use `mode="card"` (`p-3 gap-3`) with an optional
              header.
            </p>
          </PopoverCard>
        </Popover>
        <Popover>
          <PopoverTrigger render={<Button variant="outline" />}>
            Menu Popover (p-1)
          </PopoverTrigger>
          <PopoverCard mode="menu" title="Choose a project">
            <ListRow
              icon={<FolderPlusIcon />}
              title="Workstation"
              onClick={() => {}}
            />
            <ListRow icon={<BotIcon />} title="Athena" onClick={() => {}} />
          </PopoverCard>
        </Popover>
      </div>
    </Page>
  );
}

export function WorkspaceChromeExample() {
  const [nav, setNav] = useState("conversations");
  const [selectedRow, setSelectedRow] = useState("1");
  const [filter, setFilter] = useState("");
  const [athenaActive, setAthenaActive] = useState(false);
  const [pageWidth, setPageWidth] = useState<PageWidthPreset>("narrow");
  const [animated, setAnimated] = useState(true);
  const [toolsOn, setToolsOn] = useState({ files: true, web: false });
  const items = [
    { id: "1", title: "Interface alignment", meta: "2m" },
    { id: "2", title: "Theme contrast audit", meta: "1h" },
    { id: "3", title: "Schedule runner", meta: "1d" },
  ].filter((item) =>
    item.title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          Toggle sidebars in the bottom bar, hover list rows, and switch page
          widths.
        </span>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            size="sm"
            aria-label="Animated"
            checked={animated}
            onCheckedChange={setAnimated}
          />
          <span>Animated</span>
        </div>
      </div>
      <WorkspaceChrome
        animated={animated}
        activeNav={nav}
        onSelectNav={setNav}
        nav={[
          {
            id: "conversations",
            label: "Conversations",
            icon: <MessagesSquareIcon />,
            badge: 3,
          },
          { id: "studios", label: "Studios", icon: <LayoutGridIcon /> },
          { id: "schedules", label: "Schedules", icon: <ClockIcon /> },
          { id: "settings", label: "Preferences", icon: <SettingsIcon /> },
        ]}
        primaryFooter={(compact) => (
          <AvatarButton
            label="Athena"
            shortcut="Ctrl+."
            compact={compact}
            active={athenaActive}
            onClick={() => setAthenaActive((open) => !open)}
            avatar={
              <span className="grid size-full place-items-center bg-primary text-xs font-semibold text-primary-foreground">
                A
              </span>
            }
          />
        )}
        secondaryTitle="Conversations"
        secondaryCount={items.length}
        secondaryFilter={filter}
        onSecondaryFilterChange={setFilter}
        secondaryHeaderActions={
          <ControlButton label="New conversation">
            <PlusIcon />
          </ControlButton>
        }
        secondaryContent={
          <div className="flex flex-col gap-0.5">
            {items.map((item) => (
              <ListRow
                key={item.id}
                title={item.title}
                dense
                selected={selectedRow === item.id}
                animated={animated}
                onClick={() => setSelectedRow(item.id)}
                hoverActions={
                  <RowAction label={`Delete ${item.title}`} destructive>
                    <Trash2Icon />
                  </RowAction>
                }
                actions={
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {item.meta}
                  </span>
                }
              />
            ))}
          </div>
        }
        rightTitle="Setup"
        rightHeaderActions={<Badge variant="secondary">Conversation</Badge>}
        rightContent={
          <div className="flex flex-col gap-3">
            <PageSection title="Tools">
              <ListRow
                title="Files"
                actions={
                  <Switch
                    size="sm"
                    checked={toolsOn.files}
                    onCheckedChange={(files) =>
                      setToolsOn((prev) => ({ ...prev, files }))
                    }
                  />
                }
              />
              <ListRow
                title="Web Search"
                actions={
                  <Switch
                    size="sm"
                    checked={toolsOn.web}
                    onCheckedChange={(web) =>
                      setToolsOn((prev) => ({ ...prev, web }))
                    }
                  />
                }
              />
            </PageSection>
          </div>
        }
        projectLabel="workstation"
        onOpenCommands={() => {}}
        statusRight={<span className="tabular-nums">3% context</span>}
      >
        <PageShell
          width={pageWidth}
          header={
            <PageHeader
              icon={<SettingsIcon />}
              title={`Active view: ${nav}`}
              actions={
                <SegmentedControl
                  label="Content width"
                  size="sm"
                  value={pageWidth}
                  onChange={setPageWidth}
                  animated={animated}
                  options={[
                    { value: "narrow", label: "Narrow" },
                    { value: "medium", label: "Medium" },
                    { value: "wide", label: "Wide" },
                  ]}
                />
              }
            />
          }
        >
          <PageSection
            title="Common page surface"
            description="Test how narrow, medium, and wide pages sit between the sidebars."
          >
            <div className="rounded-lg border border-border/60 bg-muted/30 p-4 text-xs text-muted-foreground">
              Resize the stage or toggle the sidebars below to inspect alignment
              and transitions.
            </div>
          </PageSection>
        </PageShell>
      </WorkspaceChrome>
    </Page>
  );
}

export function HintExample() {
  return (
    <Page>
      <Case label="Styled Tooltip replacing native title= attributes">
        <div className="flex flex-wrap items-center gap-3 px-2">
          <Hint label="/home/hyperoot/Projects/workstation">
            <span className="max-w-40 truncate font-mono text-xs text-muted-foreground">
              /home/hyperoot/Projects/workstation
            </span>
          </Hint>
          <Hint label="Open Command Palette" shortcut="Ctrl+K">
            <Badge variant="secondary">Commands</Badge>
          </Hint>
        </div>
      </Case>
    </Page>
  );
}

const STATUSES: readonly Status[] = [
  "working",
  "waiting",
  "failed",
  "new",
  "stopped",
  "done",
];

export function StatusIconExample() {
  return (
    <Page>
      <Case label="The six states: one colour and one icon each">
        <div className="grid grid-cols-3 gap-3 px-2">
          {STATUSES.map((status) => (
            <div
              key={status}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2.5",
                STATUS[status].tint,
              )}
            >
              <StatusIcon status={status} className="size-5" />
              <span className={cn("text-sm font-medium", STATUS[status].text)}>
                {STATUS[status].label}
              </span>
            </div>
          ))}
        </div>
      </Case>
      <Case label="Count badges, as on Board columns">
        <div className="flex flex-wrap items-center gap-2 px-2">
          {STATUSES.slice(0, 4).map((status, index) => (
            <span
              key={status}
              className={cn(
                "rounded-full px-2 text-xs font-semibold tabular-nums",
                STATUS[status].solid,
              )}
            >
              {index + 1}
            </span>
          ))}
        </div>
      </Case>
    </Page>
  );
}

export function AvatarButtonExample() {
  const [active, setActive] = useState(true);
  return (
    <Page>
      <Case label="Expanded vs. Compact (fills 28px inside 32px rail instead of 18px inside padding)">
        <div className="flex items-center gap-4 px-2">
          <div className="w-44 rounded-lg border border-border bg-sidebar p-1.5">
            <AvatarButton
              label="Athena"
              active={active}
              onClick={() => setActive((prev) => !prev)}
              avatar={
                <span className="grid size-full place-items-center bg-primary text-xs font-semibold text-primary-foreground">
                  A
                </span>
              }
            />
          </div>
          <div className="flex w-12 items-center justify-center rounded-lg border border-border bg-sidebar p-1.5">
            <AvatarButton
              label="Athena"
              shortcut="Ctrl+."
              compact
              active={active}
              onClick={() => setActive((prev) => !prev)}
              avatar={
                <span className="grid size-full place-items-center bg-primary text-xs font-semibold text-primary-foreground">
                  A
                </span>
              }
            />
          </div>
        </div>
      </Case>
    </Page>
  );
}

export function DataCardExample() {
  const [on, setOn] = useState(true);
  return (
    <Page>
      <div className="grid gap-3 sm:grid-cols-2">
        <DataCard
          title="Morning summary"
          description="Summarize unread threads and open tasks."
          dimmed={!on}
          headerAction={
            <Switch
              size="sm"
              aria-label="Toggle schedule"
              checked={on}
              onCheckedChange={setOn}
            />
          }
          meta={
            <>
              <Badge variant="secondary">Every day</Badge>
              <Badge variant="secondary">In 4h</Badge>
            </>
          }
          hoverActions={
            <>
              <RowAction label="Edit">
                <PencilIcon />
              </RowAction>
              <RowAction label="Delete" destructive>
                <Trash2Icon />
              </RowAction>
            </>
          }
        />
        <DataCard
          title="Failed run"
          description="Could not reach the remote provider."
          invalid
          headerAction={<Badge variant="destructive">Error</Badge>}
          meta={<Badge variant="secondary">Yesterday</Badge>}
          hoverActions={
            <RowAction label="Retry">
              <RefreshCwIcon />
            </RowAction>
          }
        />
      </div>
    </Page>
  );
}

export function FilterHeaderExample() {
  const [filter, setFilter] = useState("");
  return (
    <Page>
      <div className="w-64 rounded-lg border border-border bg-sidebar">
        <FilterHeader
          title="Conversations"
          count={12}
          filterValue={filter}
          onFilterChange={setFilter}
          filterPlaceholder="Filter conversations"
          actions={
            <ControlButton label="New conversation">
              <PlusIcon />
            </ControlButton>
          }
        />
      </div>
    </Page>
  );
}

export function ButtonPrimitiveExample() {
  return (
    <Page>
      <Case label="Variants">
        <div className="flex flex-wrap items-center gap-2 px-2">
          <Button variant="default">Default</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="link">Link</Button>
        </div>
      </Case>
      <Case label="Sizes">
        <div className="flex flex-wrap items-center gap-2 px-2">
          <Button size="xs">Extra small</Button>
          <Button size="sm">Small</Button>
          <Button size="default">Default</Button>
          <Button size="lg">Large</Button>
          <Button size="icon-sm" aria-label="Save small">
            <SaveIcon />
          </Button>
          <Button size="icon" aria-label="Save default">
            <SaveIcon />
          </Button>
        </div>
      </Case>
    </Page>
  );
}

export function InputTextareaExample() {
  return (
    <Page>
      <Case label="Standard 1px-bordered Input & InputGroup">
        <div className="grid gap-3 px-2">
          <Input placeholder="Workspace name" />
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder="Search settings..." />
          </InputGroup>
          <Input disabled placeholder="Disabled input" />
        </div>
      </Case>
      <Case label="Textarea">
        <div className="px-2">
          <Textarea rows={3} placeholder="Instructions for the agent..." />
        </div>
      </Case>
    </Page>
  );
}

export function SelectSwitchExample() {
  const [model, setModel] = useState("luna");
  const [enabled, setEnabled] = useState(true);
  const [slider, setSlider] = useState([40]);
  return (
    <Page>
      <SettingsGroup>
        <SettingsItem
          title="Select"
          description="Consistent 4px-inset menu items."
        >
          <Select
            value={model}
            onValueChange={(next) => next && setModel(next)}
          >
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="luna">GPT-6 Luna</SelectItem>
              <SelectItem value="sonnet">Claude Sonnet</SelectItem>
              <SelectItem value="gemini">Gemini Pro</SelectItem>
            </SelectContent>
          </Select>
        </SettingsItem>
        <SettingsItem
          title="Switch"
          description="Compact and default toggle states."
        >
          <div className="flex items-center gap-3">
            <Switch
              size="sm"
              aria-label="Small switch"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
            <Switch
              aria-label="Default switch"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </div>
        </SettingsItem>
        <SettingsItem title="Slider" description="Continuous range control.">
          <div className="w-36">
            <Slider
              value={slider}
              onValueChange={(next) =>
                setSlider(Array.isArray(next) ? [...next] : [next])
              }
              max={100}
              step={1}
            />
          </div>
        </SettingsItem>
      </SettingsGroup>
    </Page>
  );
}

export function BadgeKbdExample() {
  return (
    <Page>
      <Case label="Badges">
        <div className="flex flex-wrap items-center gap-2 px-2">
          <Badge variant="default">Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="destructive">Destructive</Badge>
        </div>
      </Case>
      <Case label="Shortcuts, Spinner & Skeleton">
        <div className="flex flex-wrap items-center gap-4 px-2">
          <div className="flex items-center gap-1.5">
            <Kbd>Ctrl+K</Kbd>
            <Kbd>Shift+Enter</Kbd>
          </div>
          <Spinner />
          <Skeleton className="h-5 w-28 rounded-md" />
        </div>
      </Case>
    </Page>
  );
}

export function TabsPrimitiveExample() {
  const [open, setOpen] = useState(true);
  return (
    <Page>
      <Case label="Tabs">
        <Tabs defaultValue="general" className="px-2">
          <TabsList>
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="appearance">Appearance</TabsTrigger>
            <TabsTrigger value="security">Security</TabsTrigger>
          </TabsList>
          <TabsContent
            value="general"
            className="pt-2 text-xs text-muted-foreground"
          >
            General workspace preferences.
          </TabsContent>
          <TabsContent
            value="appearance"
            className="pt-2 text-xs text-muted-foreground"
          >
            Themes, radius, and typography.
          </TabsContent>
          <TabsContent
            value="security"
            className="pt-2 text-xs text-muted-foreground"
          >
            Sessions and access controls.
          </TabsContent>
        </Tabs>
      </Case>
      <Case label="Collapsible">
        <Collapsible open={open} onOpenChange={setOpen} className="px-2">
          <CollapsibleTrigger className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <ChevronRightIcon
              className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`}
            />
            Advanced details
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2 pl-5 text-xs text-muted-foreground">
            Collapsible content uses the shared motion curve.
          </CollapsibleContent>
        </Collapsible>
      </Case>
    </Page>
  );
}

export function TablePrimitiveExample() {
  return (
    <Page>
      <div className="rounded-lg border border-border/75 bg-card/50">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Session</TableHead>
              <TableHead>Location</TableHead>
              <TableHead className="text-right">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell className="font-medium">Brave on Linux</TableCell>
              <TableCell className="text-muted-foreground">
                Kolkata, IN
              </TableCell>
              <TableCell className="text-right">
                <Badge variant="secondary">Current</Badge>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell className="font-medium">Chrome on Linux</TableCell>
              <TableCell className="text-muted-foreground">
                Kolkata, IN
              </TableCell>
              <TableCell className="text-right text-xs text-muted-foreground">
                18d ago
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </Page>
  );
}

export function SettingsSectionExample() {
  const [on, setOn] = useState(true);
  return (
    <Page>
      <SettingsSection
        title="Answers"
        line="A section: a title, one line on what it changes, then its rows in a group."
        actions={
          <ControlButton label="Reset this section">
            <RotateCcwIcon />
          </ControlButton>
        }
      >
        <SettingsGroup>
          <SettingsRow
            label="Summarize when full"
            hint="A row with a switch in the control column."
          >
            <Switch
              aria-label="Summarize when full"
              checked={on}
              onCheckedChange={setOn}
            />
          </SettingsRow>
          <SettingsRow
            label="Retries"
            hint="Badges sit beside the name."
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
          <SettingsRow
            label="An indented row"
            hint="For a setting that belongs to the one above."
            indent
          >
            <Switch aria-label="An indented row" />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection
        title="Image generation"
        badge={<ComingSoonBadge about="What it will do, in the tooltip." />}
        line="A whole section can be coming."
      >
        <SettingsGroup>
          <ComingSoonRow
            label="Voice dictation"
            hint="Greyed out, with how the control will look."
            about="Local speech to text, or a cloud service with your own key."
            preview={
              <SegmentedControl
                size="sm"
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
      </SettingsSection>
    </Page>
  );
}

export function StepSliderExample() {
  const [limit, setLimit] = useState("200000");
  const [at, setAt] = useState("85");
  return (
    <Page>
      <SettingsGroup>
        <SettingsRow
          label="Context limit"
          hint="Steps from a list, with the recommended one marked."
          wide
        >
          <StepSlider
            label="Context limit"
            steps={CONTEXT_STEPS}
            value={limit}
            onChange={setLimit}
            recommended={["200000"]}
            ticks={["64000", "200000", "1000000"]}
          />
        </SettingsRow>
        <SettingsRow
          label="Summarize at"
          hint="A recommended range, said in words."
          wide
        >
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
            {...(font.id === "mono" ? { detail: "Yours" } : {})}
            chosen={chosen === font.id}
            onChoose={() => setChosen(font.id)}
            preview={
              <span className="text-2xl" style={{ fontFamily: font.family }}>
                Aa
              </span>
            }
            {...(font.id === "mono"
              ? {
                  actions: (
                    <ControlButton label="Remove this font" size="icon-xs">
                      <Trash2Icon />
                    </ControlButton>
                  ),
                }
              : {})}
          />
        ))}
      </ChoiceGrid>
    </Page>
  );
}
