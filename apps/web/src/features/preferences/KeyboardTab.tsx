// The Keyboard tab: every command with its keys, where each key applies, and where the binding comes from.
// Change records the next key pressed; a key that another command already uses where this one applies is named.
import type { KeyRule } from "@workstation/protocol";
import {
  Button,
  IconButton,
  Input,
  Kbd,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ToggleGroup,
  ToggleGroupItem,
} from "@workstation/ui";
import { PencilIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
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

export function KeyboardTab() {
  const { registry, rules, platform } = useCommands();
  const preferences = usePreferences();
  const [filter, setFilter] = useState("");
  const [show, setShow] = useState<"all" | "changed" | "conflicts">("all");
  const [recording, setRecording] = useState<Recording>();
  const [pressed, setPressed] = useState<string>();
  useContextKey("recordingKeys", recording !== undefined);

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
  const commands = registry
    .all()
    .filter((command) =>
      show === "changed"
        ? changed.has(command.id)
        : show === "conflicts"
          ? clashing.has(command.id)
          : true,
    )
    .filter((command) => {
      if (words === "") return true;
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
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) || a.title.localeCompare(b.title),
    );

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
        <Input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Search by name, command ID or key"
          aria-label="Search commands or keys"
          className="min-w-60 flex-1"
        />
        <ToggleGroup
          variant="segmented"
          aria-label="Show"
          value={[show]}
          onValueChange={(next) => {
            if (next[0] !== undefined) setShow(next[0]);
          }}
        >
          {[
            { value: "all", label: "All" },
            { value: "changed", label: `Changed by you ${changed.size}` },
            { value: "conflicts", label: `Conflicts ${clashing.size}` },
          ].map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {preferences.error !== undefined ? (
        <p role="alert" className="text-xs text-destructive">
          {preferences.error}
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
          {commands.flatMap((command, at) => {
            const bindings = rules.filter(
              (rule) => rule.command === command.id,
            );
            const rows: (ActiveRule | undefined)[] =
              bindings.length === 0 ? [undefined] : bindings;
            const header =
              commands[at - 1]?.category === command.category ? null : (
                <TableRow
                  key={`group:${command.category}`}
                  className="border-0 hover:bg-transparent"
                >
                  <TableCell
                    colSpan={5}
                    className="pt-4 pb-1 text-xs font-medium text-muted-foreground"
                  >
                    {command.category}
                  </TableCell>
                </TableRow>
              );
            return [
              header,
              ...rows.map((binding, index) => (
                <Row
                  key={`${command.id}:${binding?.key ?? "none"}:${binding?.when ?? ""}`}
                  command={command}
                  binding={binding}
                  first={index === 0}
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
  onReset,
}: {
  command: Command;
  binding: ActiveRule | undefined;
  first: boolean;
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
