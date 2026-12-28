// The Keyboard tab: every command with its keys, where each key applies, and where the binding comes from, sorted by
// command ID. Any command can have several keys: Change records the next key pressed for one of them, Add another
// records an extra one, and a key another command already uses where this one applies is named. "Find by keys" takes
// the next key pressed and lists the commands it runs; the filter menu narrows to commands with keys, without
// keys, changed by you, or in conflict, and shows the settings-page commands only when asked.

import type { KeyRule } from "@workstation/protocol";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  ErrorLine,
  Hint,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@workstation/ui";
import { KeyboardIcon, ListFilterIcon, SearchIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { type ActiveRule, conflictsOf } from "@/commands/bindings.ts";
import { useCommands, useContextKey } from "@/commands/CommandProvider.tsx";
import { chordFromEvent, displayChord } from "@/commands/keys.ts";
import {
  isCustomized,
  rebind,
  removeBinding,
  resetCommand,
} from "@/commands/user-rules.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { type Recording, Row } from "./ShortcutRow.tsx";

type Show = "all" | "keys" | "none" | "changed" | "conflicts";

export function KeyboardTab() {
  const { registry, rules, platform } = useCommands();
  const preferences = usePreferences();
  const [filter, setFilter] = useState("");
  const [show, setShow] = useState<Show>("all");
  // The "find.*" commands that open a settings page; hidden unless asked for.
  const [pages, setPages] = useState(false);
  const filtered = show !== "all" || pages;
  const [recording, setRecording] = useState<Recording>();
  const [pressed, setPressed] = useState<string>();
  // Find by keys: listening for the keys, then the keys pressed, which the list narrows to.
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<string>();
  useContextKey("recordingKeys", recording !== undefined || finding);

  const save = (change: (rules: readonly KeyRule[]) => KeyRule[]) =>
    void preferences.updateKeybindings(change);

  const words = filter.trim().toLowerCase();
  const userRulesNow = preferences.preferences?.keybindings ?? [];
  const changed = new Set(
    registry
      .all()
      .filter((command) => isCustomized(userRulesNow, command.id))
      .map((command) => command.id),
  );
  const clashing = new Set(
    rules
      .filter((rule) => conflictsOf(rule, rules).length > 0)
      .map((rule) => rule.command),
  );
  const bound = new Set(rules.map((rule) => rule.command));
  const commands = registry
    .all()
    .filter((command) => pages || !command.id.startsWith("find."))
    .filter((command) =>
      show === "keys"
        ? bound.has(command.id)
        : show === "none"
          ? !bound.has(command.id)
          : show === "changed"
            ? changed.has(command.id)
            : show === "conflicts"
              ? clashing.has(command.id)
              : true,
    )
    .filter(
      (command) =>
        found === undefined ||
        rules.some((rule) => rule.command === command.id && rule.key === found),
    )
    .filter((command) => {
      if (found !== undefined || words === "") return true;
      const keys = rules
        .filter((rule) => rule.command === command.id)
        .map((rule) => displayChord(rule.key, platform).toLowerCase());
      return (
        command.title.toLowerCase().includes(words) ||
        command.category.toLowerCase().includes(words) ||
        command.id.toLowerCase().includes(words) ||
        keys.some((key) => key.includes(words))
      );
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const onFindKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!finding) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setFinding(false);
      return;
    }
    const chord = chordFromEvent(event.nativeEvent, platform);
    if (chord === undefined) return;
    setFound(chord);
    setFinding(false);
  };
  const stopFinding = () => {
    setFinding(false);
    setFound(undefined);
  };

  const onRecordKey = (event: KeyboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setRecording(undefined);
      setPressed(undefined);
      return;
    }
    const chord = chordFromEvent(event.nativeEvent, platform);
    if (chord !== undefined) setPressed(chord);
  };

  const userRules = preferences.preferences?.keybindings ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="min-w-60 flex-1">
          <InputGroupAddon>
            {finding || found !== undefined ? <KeyboardIcon /> : <SearchIcon />}
          </InputGroupAddon>
          <InputGroupInput
            ref={(element) => {
              if (finding) element?.focus();
            }}
            readOnly={finding || found !== undefined}
            value={
              finding
                ? ""
                : found !== undefined
                  ? displayChord(found, platform)
                  : filter
            }
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={onFindKey}
            onBlur={() => setFinding(false)}
            placeholder={
              finding
                ? "Press the keys, Esc to stop"
                : "Search by name, command ID or key"
            }
            aria-label={
              finding ? "Press the keys to find" : "Search commands or keys"
            }
            className={finding || found !== undefined ? "font-mono" : undefined}
          />
          <InputGroupAddon align="inline-end">
            <DropdownMenu>
              <Hint
                label="Filter"
                render={
                  <DropdownMenuTrigger
                    render={
                      <InputGroupButton
                        size="icon-xs"
                        aria-label="Filter"
                        className={filtered ? "text-primary" : undefined}
                      />
                    }
                  />
                }
              >
                <ListFilterIcon />
              </Hint>
              <DropdownMenuContent align="end" className="min-w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Show</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={show}
                    onValueChange={(value) => setShow(value as Show)}
                  >
                    {[
                      { value: "all", label: "All" },
                      { value: "keys", label: "Has keys" },
                      { value: "none", label: "No keys" },
                      {
                        value: "changed",
                        label: "Changed by you",
                        count: changed.size,
                      },
                      {
                        value: "conflicts",
                        label: "Conflicts",
                        count: clashing.size,
                      },
                    ].map((option) => (
                      <DropdownMenuRadioItem
                        key={option.value}
                        value={option.value}
                      >
                        {option.label}
                        {option.count === undefined ? null : (
                          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                            {option.count}
                          </span>
                        )}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={pages}
                  onCheckedChange={setPages}
                >
                  Settings pages
                </DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {finding || found !== undefined ? (
              <InputGroupButton
                size="icon-xs"
                aria-label="Stop finding by keys"
                onClick={stopFinding}
              >
                <XIcon />
              </InputGroupButton>
            ) : (
              <Hint
                label="Find by keys: press them to see what they run"
                render={
                  <InputGroupButton
                    size="icon-xs"
                    aria-label="Find by keys"
                    onClick={() => setFinding(true)}
                  />
                }
              >
                <KeyboardIcon />
              </Hint>
            )}
          </InputGroupAddon>
        </InputGroup>
      </div>
      {preferences.error !== undefined ? (
        <ErrorLine>{preferences.error}</ErrorLine>
      ) : null}
      {found !== undefined && commands.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {displayChord(found, platform)} runs nothing
          {show === "all" ? "" : " in this filter"}.
        </p>
      ) : null}
      <Table>
        <TableHeader className="[&_tr]:border-0">
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-8 text-xs text-muted-foreground">
              Command
            </TableHead>
            <TableHead className="h-8 text-xs text-muted-foreground">
              Keys
            </TableHead>
            <TableHead className="h-8 text-xs text-muted-foreground">
              Where it works
            </TableHead>
            <TableHead className="h-8 text-xs text-muted-foreground">
              From
            </TableHead>
            <TableHead className="h-8" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {commands.flatMap((command) => {
            const bindings = rules.filter(
              (rule) => rule.command === command.id,
            );
            // A command without keys has one empty row; adding another key to one with keys records in a new row.
            const adding =
              recording?.command === command.id &&
              recording.replacing === undefined &&
              bindings.length > 0;
            const rows: (ActiveRule | undefined)[] =
              bindings.length === 0
                ? [undefined]
                : adding
                  ? [...bindings, undefined]
                  : bindings;
            return [
              ...rows.map((binding, index) => (
                <Row
                  key={`${command.id}:${binding?.key ?? "new"}:${binding?.when ?? ""}`}
                  command={command}
                  binding={binding}
                  first={index === 0}
                  bound={bindings.length > 0}
                  customized={isCustomized(userRules, command.id)}
                  recording={
                    recording?.command === command.id &&
                    recording.replacing === binding
                  }
                  pressed={pressed}
                  conflicts={
                    pressed === undefined
                      ? []
                      : conflictsOf(
                          {
                            key: pressed,
                            command: command.id,
                            ...(binding?.when === undefined
                              ? {}
                              : { when: binding.when }),
                          },
                          rules,
                        ).map(
                          (rule) =>
                            registry.get(rule.command)?.title ?? rule.command,
                        )
                  }
                  platform={platform}
                  onRecordKey={onRecordKey}
                  onChange={() => {
                    setPressed(undefined);
                    setRecording({ command: command.id, replacing: binding });
                  }}
                  onCancel={() => {
                    setRecording(undefined);
                    setPressed(undefined);
                  }}
                  onSave={() => {
                    if (pressed === undefined) return;
                    const key = pressed;
                    save((current) =>
                      rebind(current, command.id, binding, key),
                    );
                    setRecording(undefined);
                    setPressed(undefined);
                  }}
                  onRemove={() => {
                    if (binding !== undefined)
                      save((current) => removeBinding(current, binding));
                  }}
                  onAdd={() => {
                    setPressed(undefined);
                    setRecording({ command: command.id, replacing: undefined });
                  }}
                  onReset={() =>
                    save((current) => resetCommand(current, command.id))
                  }
                />
              )),
            ];
          })}
        </TableBody>
      </Table>
    </div>
  );
}
