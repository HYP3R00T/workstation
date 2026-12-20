// The Keyboard tab: every command with its keys, where each key applies, and where the binding comes from, sorted by
// command ID. Any command can have several keys: Change records the next key pressed for one of them, Add another
// records an extra one, and a key another command already uses where this one applies is named. "Find by keys" takes
// the next key pressed and lists the commands it runs; the filter menu narrows to commands with keys, without
// keys, changed by you, or in conflict, and shows the settings-page commands only when asked.
import type { KeyRule } from "@workstation/protocol";
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  IconButton,
  Input,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  Kbd,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workstation/ui";
import {
  KeyboardIcon,
  ListFilterIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { type ActiveRule, conflictsOf } from "@/commands/bindings.ts";
import { useCommands, useContextKey } from "@/commands/CommandProvider.tsx";
import { chordFromEvent, displayChord } from "@/commands/keys.ts";
import type { Command } from "@/commands/registry.ts";
import {
  isCustomized,
  rebind,
  removeBinding,
  resetCommand,
} from "@/commands/user-rules.ts";
import { usePreferences } from "./use-preferences.tsx";

const SOURCE: Record<ActiveRule["layer"], string> = {
  default: "Default",
  studio: "Studio",
  user: "You",
};

type Recording = { command: string; replacing: ActiveRule | undefined };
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
              <DropdownMenuContent align="end" className="w-56">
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
        <p role="alert" className="text-xs text-destructive">
          {preferences.error}
        </p>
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

function Row({
  command,
  binding,
  first,
  bound,
  customized,
  recording,
  pressed,
  conflicts,
  platform,
  onRecordKey,
  onChange,
  onCancel,
  onSave,
  onRemove,
  onAdd,
  onReset,
}: {
  command: Command;
  binding: ActiveRule | undefined;
  first: boolean;
  /** The command has at least one key, so this row can offer another. */
  bound: boolean;
  customized: boolean;
  recording: boolean;
  pressed: string | undefined;
  conflicts: string[];
  platform: "mac" | "other";
  onRecordKey: (event: KeyboardEvent<HTMLInputElement>) => void;
  onChange: () => void;
  onCancel: () => void;
  onSave: () => void;
  onRemove: () => void;
  onAdd: () => void;
  onReset: () => void;
}) {
  return (
    <TableRow className="group/row border-0 align-top">
      <TableCell className="whitespace-normal py-2 pr-3">
        {first ? (
          <>
            {command.title}
            <div className="font-mono text-[11px] text-muted-foreground/70">
              {command.id}
              {command.slash?.length ? `  ${command.slash.join(" ")}` : ""}
            </div>
          </>
        ) : null}
      </TableCell>
      <TableCell className="whitespace-normal py-2 pr-3">
        {recording ? (
          <div>
            <Input
              readOnly
              aria-label="Press the new keys"
              ref={(element) => element?.focus()}
              onKeyDown={onRecordKey}
              value={
                pressed === undefined ? "" : displayChord(pressed, platform)
              }
              placeholder="Press the keys, Esc to cancel"
              className="h-7 font-mono text-xs md:text-xs"
            />
            {conflicts.length > 0 ? (
              <p className="mt-1 text-xs text-destructive">
                Also used here by {conflicts.join(", ")}. Yours will win.
              </p>
            ) : null}
          </div>
        ) : binding !== undefined ? (
          <Kbd>{displayChord(binding.key, platform)}</Kbd>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal py-2 pr-3 font-mono text-xs text-muted-foreground">
        {binding === undefined ? "" : (binding.when ?? "everywhere")}
      </TableCell>
      <TableCell className="whitespace-normal py-2 pr-3 text-xs">
        {binding === undefined ? null : binding.layer === "default" ? (
          <span className="text-muted-foreground">default</span>
        ) : (
          <span
            className={
              binding.layer === "user"
                ? "rounded-md bg-primary/15 px-1.5 py-0.5 text-primary"
                : "rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground"
            }
          >
            {SOURCE[binding.layer].toLowerCase()}
          </span>
        )}
      </TableCell>
      <TableCell className="whitespace-normal py-2">
        <div
          className={
            recording
              ? "flex justify-end gap-1"
              : "flex justify-end gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100"
          }
        >
          {recording ? (
            <>
              <Button
                size="xs"
                disabled={pressed === undefined}
                onClick={onSave}
              >
                Save
              </Button>
              <Button size="xs" variant="ghost" onClick={onCancel}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <IconButton
                label={binding === undefined ? "Add a key" : "Change the key"}
                onClick={onChange}
              >
                {binding === undefined ? <PlusIcon /> : <PencilIcon />}
              </IconButton>
              {binding !== undefined ? (
                <IconButton danger label="Remove" onClick={onRemove}>
                  <Trash2Icon />
                </IconButton>
              ) : null}
              {first && bound ? (
                <IconButton label="Add another key" onClick={onAdd}>
                  <PlusIcon />
                </IconButton>
              ) : null}
              {first && customized ? (
                <IconButton label="Reset to default" onClick={onReset}>
                  <RotateCcwIcon />
                </IconButton>
              ) : null}
            </>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
