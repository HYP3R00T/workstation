// One example for each gallery entry: the component with fixture props and just enough state to be tried. Nothing here
// talks to Core, so every example also works in any project that imports the components.

import {
  Button,
  Chip,
  ColorChoice,
  ControlButton,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  FilterBox,
  type FolderItem,
  Folders,
  FoldGroup,
  FoldRow,
  FoldSection,
  GlyphChoice,
  IconChoice,
  Input,
  KindMark,
  PageBar,
  PickerGroup,
  ReadBlock,
  Section,
} from "@workstation/ui";
import {
  AlignLeftIcon,
  BotIcon,
  CodeIcon,
  FileTextIcon,
  FolderPlusIcon,
  ListIcon,
  PencilIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  Trash2Icon,
  WrenchIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { SettingSelect, SettingsRow } from "@/features/preferences/layout.tsx";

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
