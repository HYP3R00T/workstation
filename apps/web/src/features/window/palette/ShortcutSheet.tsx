// The shortcut sheet (Mod+/): every command that has a key and the keys of single pages, grouped by area, with the keys in effect now (yours where
// you changed them). A box finds one by name or key; "Change shortcuts" opens Preferences › Shortcuts.
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Kbd,
  KbdGroup,
} from "@workstation/ui";
import { KeyboardIcon, SearchIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { keysFor, useCommands } from "@/commands/CommandProvider.tsx";
import { displayChord } from "@/commands/keys.ts";
import { PAGE_KEYS } from "./page-keys.ts";

let open = false;
const listeners = new Set<() => void>();
function setOpen(next: boolean) {
  if (open === next) return;
  open = next;
  for (const listener of listeners) listener();
}

/** Opens the shortcut sheet. */
export function openShortcutSheet() {
  setOpen(true);
}

export function ShortcutSheet() {
  const shown = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
  );
  const { registry, rules, platform, run } = useCommands();
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const commands = registry
    .all()
    .map(({ id, category, title }) => ({
      category,
      title,
      keys: keysFor(id, rules).map((key) => displayChord(key, platform)),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
  const rows = [...commands, ...PAGE_KEYS]
    .filter(
      ({ category, title, keys }) =>
        keys.length > 0 &&
        (words === "" ||
          title.toLowerCase().includes(words) ||
          category.toLowerCase().includes(words) ||
          keys.some((key) => key.toLowerCase().includes(words))),
    )
    .sort((a, b) => a.category.localeCompare(b.category));
  const categories = [...new Set(rows.map((row) => row.category))];
  const close = () => {
    setOpen(false);
    setQuery("");
  };
  return (
    <Dialog
      open={shown}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent size="lg" className="max-h-[85svh] gap-3">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyboardIcon className="size-4 text-muted-foreground" />
            Keyboard shortcuts
          </DialogTitle>
          <DialogDescription className="sr-only">
            Every command that has a key, by area.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a shortcut"
            aria-label="Find a shortcut"
            className="pl-8"
          />
        </div>
        <div className="min-h-0 overflow-y-auto">
          {rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No shortcut matches “{query.trim()}”.
            </p>
          ) : (
            <div className="columns-1 gap-6 sm:columns-2">
              {categories.map((category) => (
                <section
                  key={category}
                  aria-label={category}
                  className="mb-4 break-inside-avoid"
                >
                  <h3 className="mb-1 text-xs font-medium text-muted-foreground">
                    {category}
                  </h3>
                  <ul className="flex flex-col">
                    {rows
                      .filter((row) => row.category === category)
                      .map(({ title, keys }) => (
                        <li
                          key={title}
                          className="flex items-center gap-3 py-1 text-sm"
                        >
                          <span className="min-w-0 flex-1">{title}</span>
                          <span className="flex shrink-0 flex-col items-end gap-1">
                            {keys.map((key) => (
                              <KbdGroup key={key}>
                                {(platform === "mac"
                                  ? [key]
                                  : key.split("+")
                                ).map((part) => (
                                  <Kbd key={part}>{part}</Kbd>
                                ))}
                              </KbdGroup>
                            ))}
                          </span>
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              close();
              setTimeout(() => run("preferences.openKeyboard"), 0);
            }}
          >
            Change shortcuts
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
