// The folder component: one structure everywhere folders are kept. Folders in a list (icon, name, path, a remove cross
// under the pointer, the page's own buttons and a switch), and under it one area to add more, with a button to choose.
// A path can be dropped or pasted onto it, or picked in the chooser (several at once); paths already listed are
// ignored. The list scrolls inside its own height, so it does not grow with the number of folders.
// It has no heading, fold or refresh: the page puts it in a folding Section and adds what it needs there.
// A browser gives no path for a folder dragged in from the system, so only a path as text or a file link counts.

import { cn } from "cn";
import {
  ChevronRightIcon,
  FolderIcon,
  FolderPlusIcon,
  FolderXIcon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx";
import { Switch } from "../ui/switch.tsx";
import { pathsFromDrop } from "./drop-paths.ts";
import { Hint } from "./Hint.tsx";

/** Only `path` is needed; everything else is optional. */
export type FolderItem = {
  path: string;
  /** The name shown; the last part of the path by default. */
  label?: string;
  /** False when the folder is not on this computer. */
  exists?: boolean;
  /** The state of its switch; on by default. */
  active?: boolean;
  /** A number the page counts in the folder; `countLabel` says what. */
  count?: number;
  /** As many small badges as wanted. */
  badges?: readonly string[];
  /** It always stays: it has no remove. */
  fixed?: boolean;
  /** Folders with the same group sit under one heading; with `onSwitchGroup` it carries a switch for them all. */
  group?: string;
  /** Buttons for this folder, such as Open in terminal, between its remove and its switch. */
  actions?: ReactNode;
};

const nameOf = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

export function Folders({
  folders: entries,
  onAdd,
  onRemove,
  onSwitch,
  onSwitchGroup,
  countLabel = "found",
  minimum = 0,
  chooser,
}: {
  folders: readonly (string | FolderItem)[];
  /** Gets the full paths to add, none of them listed yet; may answer with an error text, shown under the area. */
  onAdd:
    | ((paths: string[]) => void)
    | ((paths: string[]) => string | undefined | Promise<string | undefined>);
  onRemove: (path: string) => void;
  /** Gives each folder its switch. Leave out where a folder has no on or off. */
  onSwitch?: (path: string, on: boolean) => void;
  /** Gives each group heading a switch for all its folders. */
  onSwitchGroup?: (group: string, on: boolean) => void;
  /** What a count counts, as the tooltip finishes "14 ...": "skills found". */
  countLabel?: string;
  /** Folders that must stay: remove is off at or below this many. */
  minimum?: number;
  /**
   * Draws the dialog that picks folders, so the component knows nothing about where they come from. Without it the
   * drop area has no button and only a dropped or pasted path adds a folder.
   */
  chooser?: (chooser: {
    open: boolean;
    /** The last folder listed, a good place to start. */
    start: string | undefined;
    onClose: () => void;
    onChoose: (paths: string[]) => void;
  }) => ReactNode;
}) {
  const folders = entries.map((entry) =>
    typeof entry === "string" ? { path: entry } : entry,
  );
  const [closed, setClosed] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState<string>();
  const add = async (paths: string[]) => {
    const fresh = paths.filter(
      (path) => !folders.some((folder) => folder.path === path),
    );
    setHint(undefined);
    if (fresh.length === 0) return;
    const failed = await onAdd(fresh);
    if (typeof failed === "string") setHint(failed);
  };
  const removable =
    folders.length > minimum && folders.some((folder) => folder.fixed !== true);
  const row = (folder: FolderItem, indent: boolean) => {
    const name = folder.label ?? nameOf(folder.path);
    return (
      <li
        key={folder.path}
        className={cn(
          "group/row flex h-9 shrink-0 items-center gap-2 rounded-md pr-2 pl-2 hover:bg-muted/40",
          // A button's icon, not its empty edge, ends where a switch would.
          folder.actions !== undefined && onSwitch === undefined && "pr-0.5",
          indent && "ml-6",
          folder.active === false && "text-muted-foreground",
        )}
      >
        {folder.exists === false ? (
          <FolderXIcon className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="w-28 shrink-0 truncate text-sm">{name}</span>
        <MiddlePath path={folder.path} missing={folder.exists === false} />
        {folder.badges?.map((badge) => (
          <Badge key={badge} variant="secondary">
            {badge}
          </Badge>
        ))}
        {folder.count === undefined || folder.exists === false ? null : (
          <Hint
            label={
              <>
                {folder.count} {countLabel}
              </>
            }
            render={
              <span className="min-w-6 text-right text-xs text-muted-foreground tabular-nums" />
            }
          >
            {folder.count}
          </Hint>
        )}
        {/* Before the buttons and the switch: it shows only under the pointer, and at the end would leave a gap. */}
        {removable ? (
          <Popover>
            <PopoverTrigger
              disabled={folder.fixed === true}
              aria-label={`Remove ${name}`}
              className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-transparent text-muted-foreground opacity-0 outline-none transition-colors hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:invisible group-hover/row:opacity-100 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100"
            >
              <XIcon className="size-3" />
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="end"
              className="w-auto flex-row items-center gap-2"
            >
              <span className="max-w-48 truncate text-sm">Remove {name}?</span>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => onRemove(folder.path)}
              >
                Remove
              </Button>
            </PopoverContent>
          </Popover>
        ) : null}
        {folder.actions === undefined ? null : (
          <span className="flex shrink-0 items-center">{folder.actions}</span>
        )}
        {onSwitch === undefined ? null : (
          <Switch
            size="sm"
            aria-label={`Read ${name}`}
            checked={folder.active !== false}
            onCheckedChange={(on) => onSwitch(folder.path, on)}
          />
        )}
      </li>
    );
  };
  const groups = [
    ...new Set(folders.flatMap((f) => (f.group ? [f.group] : []))),
  ];
  return (
    <div className="flex flex-col gap-1.5">
      <section
        aria-label="Folders"
        onPaste={(event) => {
          const lines = event.clipboardData
            .getData("text/plain")
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean);
          if (lines.length > 0) void add(lines);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const paths = pathsFromDrop(event.dataTransfer);
          if (paths.length === 0) setHint("No path in that.");
          else void add(paths);
        }}
        className={cn(
          "overflow-hidden rounded-xl bg-muted/40 transition-colors",
          // A folder dragged over it: the one outline here marks where it lands.
          dragging && "bg-muted/60 ring-2 ring-ring",
        )}
      >
        {folders.length === 0 ? null : (
          <ul className="flex max-h-80 min-w-0 flex-col divide-y divide-border/40 overflow-x-hidden overflow-y-auto p-1">
            {folders.filter((f) => !f.group).map((f) => row(f, false))}
            {groups.map((group) => {
              const members = folders.filter((f) => f.group === group);
              const on = members.filter((f) => f.active !== false).length;
              const shut = closed.includes(group);
              return (
                <li key={group} className="flex flex-col">
                  <div className="flex h-9 items-center gap-2 pr-2 pl-2">
                    <button
                      type="button"
                      aria-expanded={!shut}
                      aria-label={`${shut ? "Expand" : "Collapse"} ${group}`}
                      onClick={() =>
                        setClosed((was) =>
                          shut
                            ? was.filter((g) => g !== group)
                            : [...was, group],
                        )
                      }
                      className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none"
                    >
                      <ChevronRightIcon
                        className={cn(
                          "size-4 shrink-0 text-muted-foreground transition-transform",
                          !shut && "rotate-90",
                        )}
                      />
                      <span className="truncate text-sm font-medium">
                        {group}
                      </span>
                    </button>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {on}/{members.length}
                    </span>
                    {onSwitchGroup === undefined ? null : (
                      <Switch
                        size="sm"
                        aria-label={`All of ${group}`}
                        checked={on === members.length}
                        onCheckedChange={(next) => onSwitchGroup(group, next)}
                      />
                    )}
                  </div>
                  {shut ? null : (
                    <ul className="flex flex-col">
                      {members.map((f) => row(f, true))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div
          className={cn(
            "flex min-h-9 items-center justify-between gap-2 bg-muted/20 py-1.5 px-3 text-xs text-muted-foreground",
            folders.length > 0 && "border-t border-border/60",
          )}
        >
          {chooser === undefined ? (
            <span className="inline-flex items-center gap-1.5">
              <FolderPlusIcon className="size-3.5" />
              <span>Drop or paste a path to add</span>
            </span>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPicking(true)}
                className="-ml-2 h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <FolderPlusIcon className="size-3.5" />
                <span>Add folder</span>
              </Button>
              <span className="hidden truncate text-[11px] text-muted-foreground/80 sm:inline">
                or drop / paste a path
              </span>
            </>
          )}
        </div>
      </section>
      {hint === undefined ? null : (
        <p role="alert" className="px-1 text-xs text-destructive">
          {hint}
        </p>
      )}
      {chooser?.({
        open: picking,
        start: folders.at(-1)?.path,
        onClose: () => setPicking(false),
        onChoose: (paths) => {
          setPicking(false);
          void add(paths);
        },
      })}
    </div>
  );
}

/** For a backend that takes one path at a time: `onAdd={onePerPath(addOne)}`; the last error wins. */
/** A path cut in the middle when it does not fit: the start gives way, the folder's own name stays whole. */
function MiddlePath({ path, missing }: { path: string; missing: boolean }) {
  const cut = path.replace(/[/\\]+$/, "").search(/[^/\\]*$/);
  const head = path.slice(0, cut);
  const tail = path.slice(cut);
  return (
    <Hint
      label={missing ? "Not found" : path}
      whenCut={!missing}
      render={
        <span className="flex min-w-0 flex-1 font-mono text-xs text-muted-foreground" />
      }
    >
      <span className="min-w-0 truncate">{head}</span>
      <span className="min-w-0 shrink-0 truncate">{tail}</span>
    </Hint>
  );
}

export function onePerPath(
  addOne: (path: string) => Promise<string | undefined>,
): (paths: string[]) => Promise<string | undefined> {
  return async (paths) => {
    let failed: string | undefined;
    for (const path of paths) failed = (await addOne(path)) ?? failed;
    return failed;
  };
}
