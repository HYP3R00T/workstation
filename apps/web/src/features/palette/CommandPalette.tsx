// The command palette (Mod+K): every command that applies here, searchable, with its keys.

import {
  keysFor,
  useCommands,
  useContextValues,
} from "@/commands/CommandProvider.tsx";
import { displayChord } from "@/commands/keys.ts";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Command as CommandRoot,
  CommandShortcut,
} from "@/components/ui/command.tsx";

export function CommandPalette() {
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
  // The palette lists what applies where the user was before it opened.
  const where = { ...context, paletteOpen: false, focus: "none" };
  const commands = registry
    .all()
    .filter((command) => command.palette !== false && applies(command, where))
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) || a.title.localeCompare(b.title),
    );
  return (
    <CommandDialog
      open={paletteOpen}
      onOpenChange={setPaletteOpen}
      title="Commands"
      description="Search for a command to run"
    >
      <CommandRoot>
        <CommandInput placeholder="Type a command…" data-focus="palette" />
        <CommandList>
          <CommandEmpty>No command matches.</CommandEmpty>
          <CommandGroup>
            {commands.map((command) => {
              const key = keysFor(command.id, rules)[0];
              return (
                <CommandItem
                  key={command.id}
                  value={`${command.category}: ${command.title} ${command.id} ${command.keywords ?? ""}`}
                  onSelect={() => {
                    setPaletteOpen(false);
                    // Let the dialog close and give focus back before the command moves it.
                    setTimeout(() => run(command.id), 0);
                  }}
                >
                  <span className="text-muted-foreground">
                    {command.category}:
                  </span>
                  {command.title}
                  {key !== undefined ? (
                    <CommandShortcut>
                      {displayChord(key, platform)}
                    </CommandShortcut>
                  ) : null}
                </CommandItem>
              );
            })}
          </CommandGroup>
        </CommandList>
      </CommandRoot>
    </CommandDialog>
  );
}
