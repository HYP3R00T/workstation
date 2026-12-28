// One command with its shortcuts.

import {
  Button,
  IconButton,
  Input,
  Kbd,
  TableCell,
  TableRow,
} from "@workstation/ui";
import { PencilIcon, PlusIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import type { KeyboardEvent } from "react";
import type { ActiveRule } from "@/commands/bindings.ts";
import { displayChord } from "@/commands/keys.ts";
import type { Command } from "@/commands/registry.ts";

const SOURCE: Record<ActiveRule["layer"], string> = {
  default: "Default",
  studio: "Studio",
  user: "You",
};

export type Recording = { command: string; replacing: ActiveRule | undefined };

export function Row({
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
