// The palette (Mod+K): typing finds studios, threads, what was said in them, notes and documents, and commands, grouped by kind; empty, it lists the commands that
// apply here with their keys.
// One line per row: category icon, title (matched letters bold), then the category and keys on the right.

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Command as CommandRoot,
  Kbd,
  KbdGroup,
  StatusIcon,
} from "@workstation/ui";
import {
  CommandIcon,
  CornerDownLeftIcon,
  FileTextIcon,
  FolderIcon,
  LayoutGridIcon,
  type LucideIcon,
  MessageSquareIcon,
  PaletteIcon,
  PanelLeftIcon,
  SettingsIcon,
  SparklesIcon,
  UserIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  keysFor,
  useCommands,
  useContextValues,
} from "@/commands/CommandProvider.tsx";
import { displayChord } from "@/commands/keys.ts";
import type { Command } from "@/commands/registry.ts";
import { highlightRuns, searchCommands } from "@/commands/search.ts";
import { type RunState, statusOf } from "@/state/conversations/run-state.ts";
import {
  jumpTo,
  openPage,
  useFound,
  useFoundPages,
} from "@/state/conversations/search.ts";
import { Snippet } from "./Snippet.tsx";

const RECENT_KEY = "workstation.palette.recent";
const RECENT_LIMIT = 5;

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  General: CommandIcon,
  View: PanelLeftIcon,
  Models: SparklesIcon,
  Account: UserIcon,
  Preferences: SettingsIcon,
  Appearance: PaletteIcon,
  Chat: MessageSquareIcon,
  Project: FolderIcon,
};

function readRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function remember(id: string): void {
  const next = [id, ...readRecent().filter((other) => other !== id)];
  localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, RECENT_LIMIT)));
}

/** A thread or a studio the palette can open, besides the commands. */
type PaletteThread = {
  id: number;
  title: string;
  where: string;
  state: RunState["kind"];
};
type PaletteStudio = { id: string; name: string; state: string };

export function CommandPalette({
  threads = [],
  studios = [],
  onThread,
  onStudio,
}: {
  threads?: readonly PaletteThread[];
  studios?: readonly PaletteStudio[];
  onThread?: (id: number) => void;
  onStudio?: (id: string) => void;
}) {
  const {
    registry,
    rules,
    platform,
    applies,
    run,
    paletteOpen,
    setPaletteOpen,
  } = useCommands();
  const context = useContextValues();
  const [query, setQuery] = useState("");
  const said = useFound(query).slice(0, 8);
  const pages = useFoundPages(query);
  // The palette lists what applies where the user was before it opened.
  const where = { ...context, paletteOpen: false, focus: "none" };
  const commands = registry
    .all()
    .filter((command) => command.palette !== false && applies(command, where))
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) || a.title.localeCompare(b.title),
    );
  const searching = query.trim() !== "";
  const results = searching ? searchCommands(query, commands) : [];
  const needle = query.trim().toLowerCase();
  const threadsFound = searching
    ? threads
        .filter((thread) => thread.title.toLowerCase().includes(needle))
        .slice(0, 6)
    : [];
  const studiosFound = searching
    ? studios.filter((studio) => studio.name.toLowerCase().includes(needle))
    : [];
  const leave = (then: () => void) => {
    setPaletteOpen(false);
    setQuery("");
    setTimeout(then, 0);
  };
  const recent = useMemo(
    () => (paletteOpen ? readRecent() : []),
    [paletteOpen],
  );

  const choose = (id: string) => {
    remember(id);
    setPaletteOpen(false);
    // Let the dialog close and give focus back before the command moves it.
    setTimeout(() => run(id), 0);
  };

  const row = (
    command: Command,
    indexes: readonly number[],
    showCategory: boolean,
    value: string = command.id,
  ) => {
    const key = keysFor(command.id, rules)[0];
    const Icon = CATEGORY_ICONS[command.category] ?? CommandIcon;
    return (
      <CommandItem
        key={value}
        value={value}
        onSelect={() => choose(command.id)}
        className="h-9 gap-3 px-3 [&>svg:last-child]:hidden"
      >
        <Icon className="text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">
          {highlightRuns(command.title, indexes).map(([text, matched], at) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: runs are positional
              key={at}
              className={
                matched ? "font-semibold text-foreground" : "text-foreground/80"
              }
            >
              {text}
            </span>
          ))}
        </span>
        {showCategory ? (
          <span className="shrink-0 text-xs text-muted-foreground">
            {command.category}
          </span>
        ) : null}
        {key !== undefined ? (
          <KbdGroup className="shrink-0">
            {(platform === "mac"
              ? [displayChord(key, platform)]
              : displayChord(key, platform).split("+")
            ).map((part) => (
              <Kbd key={part}>{part}</Kbd>
            ))}
          </KbdGroup>
        ) : null}
      </CommandItem>
    );
  };

  const recentCommands = recent.flatMap((id) => {
    const command = commands.find((candidate) => candidate.id === id);
    return command === undefined ? [] : [command];
  });
  const categories = [...new Set(commands.map((command) => command.category))];

  return (
    <CommandDialog
      open={paletteOpen}
      onOpenChange={(open) => {
        setPaletteOpen(open);
        if (!open) setQuery("");
      }}
      title="Commands"
      description="Search for a command to run"
      className="top-[14vh] sm:max-w-2xl"
    >
      <CommandRoot shouldFilter={false} className="p-0">
        <div className="border-b p-2">
          <CommandInput
            placeholder="Search threads, messages, files, studios and commands…"
            data-focus="palette"
            value={query}
            onValueChange={setQuery}
            fieldClassName="h-10! rounded-lg! *:data-[slot=input-group-addon]:pl-3!"
            className="text-base"
          />
        </div>
        <CommandList className="max-h-[min(28rem,55vh)] p-2">
          <CommandEmpty>Nothing matches “{query.trim()}”.</CommandEmpty>
          {searching ? (
            <>
              {studiosFound.length === 0 ? null : (
                <CommandGroup heading="Studios" className="p-0 pb-1">
                  {studiosFound.map((studio) => (
                    <CommandItem
                      key={studio.id}
                      value={`studio:${studio.id}`}
                      onSelect={() => leave(() => onStudio?.(studio.id))}
                      className="h-9 gap-3 px-3 [&>svg:last-child]:hidden"
                    >
                      <LayoutGridIcon className="text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">
                        {studio.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {studio.state}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {threadsFound.length === 0 ? null : (
                <CommandGroup heading="Threads" className="p-0 pb-1">
                  {threadsFound.map((thread) => (
                    <CommandItem
                      key={thread.id}
                      value={`thread:${thread.id}`}
                      onSelect={() => leave(() => onThread?.(thread.id))}
                      className="h-9 gap-3 px-3 [&>svg:last-child]:hidden"
                    >
                      <StatusIcon status={statusOf(thread.state)} />
                      <span className="min-w-0 flex-1 truncate">
                        {thread.title}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {thread.where}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {said.length === 0 ? null : (
                <CommandGroup heading="Messages" className="p-0 pb-1">
                  {said.map((line) => (
                    <CommandItem
                      key={`${line.conversationId}:${line.entryId}`}
                      value={`message:${line.conversationId}:${line.entryId}`}
                      onSelect={() =>
                        leave(() => {
                          jumpTo(line);
                          onThread?.(line.conversationId);
                        })
                      }
                      className="h-9 gap-3 px-3 [&>svg:last-child]:hidden"
                    >
                      <MessageSquareIcon className="text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        <Snippet text={line.snippet} />
                      </span>
                      <span className="max-w-[35%] shrink-0 truncate text-xs text-muted-foreground">
                        {line.title}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
              {results.length === 0 ? null : (
                <CommandGroup heading="Commands" className="p-0">
                  {results.map(({ command, match }) =>
                    row(command, match.indexes, true),
                  )}
                </CommandGroup>
              )}
              {pages.length === 0 ? null : (
                <CommandGroup heading="Files" className="p-0 pb-1">
                  {pages.map((page) => (
                    <CommandItem
                      key={page.path}
                      value={`page:${page.path}`}
                      onSelect={() => leave(() => openPage.set(page))}
                      className="h-9 gap-3 px-3 [&>svg:last-child]:hidden"
                    >
                      <FileTextIcon className="text-muted-foreground" />
                      <span className="max-w-[40%] shrink-0 truncate">
                        {page.name}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        <Snippet text={page.snippet} />
                      </span>
                      <span className="max-w-[25%] shrink-0 truncate text-xs text-muted-foreground">
                        {page.project}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </>
          ) : (
            <>
              {recentCommands.length > 0 ? (
                <CommandGroup heading="Recent" className="p-0 pb-1">
                  {recentCommands.map((command) =>
                    row(command, [], false, `recent:${command.id}`),
                  )}
                </CommandGroup>
              ) : null}
              {categories.map((category) => (
                <CommandGroup
                  key={category}
                  heading={category}
                  className="p-0 pb-1"
                >
                  {commands
                    .filter((command) => command.category === category)
                    .map((command) => row(command, [], false))}
                </CommandGroup>
              ))}
            </>
          )}
        </CommandList>
        <div className="flex items-center gap-4 border-t px-4 py-2 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <KbdGroup>
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
            </KbdGroup>
            Navigate
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>
              <CornerDownLeftIcon />
            </Kbd>
            Open
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Esc</Kbd>
            Close
          </span>
        </div>
      </CommandRoot>
    </CommandDialog>
  );
}
