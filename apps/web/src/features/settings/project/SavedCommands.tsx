// A project's saved commands: a name and a shell command each, run from the terminal's Run menu or the palette, and
// listed for the project's agents to build and check their work with. Each row saves when it loses focus.
import type { SavedCommand } from "@workstation/protocol";
import { Button, Hint, Input } from "@workstation/ui";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

type Row = { name: string; command: string };

export function SavedCommands({
  commands,
  onSave,
}: {
  commands: readonly SavedCommand[];
  onSave: (commands: SavedCommand[]) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => [...commands]);
  useEffect(() => setRows([...commands]), [commands]);
  const complete = (list: readonly Row[]) =>
    list
      .map((row) => ({ name: row.name.trim(), command: row.command.trim() }))
      .filter((row) => row.name !== "" && row.command !== "");
  const save = (list: readonly Row[]) => {
    const next = complete(list);
    if (JSON.stringify(next) !== JSON.stringify(commands)) onSave(next);
  };
  const change = (index: number, patch: Partial<Row>) =>
    setRows((current) =>
      current.map((row, at) => (at === index ? { ...row, ...patch } : row)),
    );
  return (
    <div className="flex flex-col gap-2">
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          None yet. Save the commands you run often, such as tests or a dev
          server: they run in the terminal with one click, and agents use them
          to check their work.
        </p>
      ) : null}
      {rows.map((row, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows have no identity until saved; their place is it
        <div key={index} className="flex items-center gap-2">
          <Input
            aria-label="Name"
            placeholder="Name"
            value={row.name}
            onChange={(event) => change(index, { name: event.target.value })}
            onBlur={() => save(rows)}
            className="w-40 shrink-0"
          />
          <Input
            aria-label="Command"
            placeholder="pnpm test"
            value={row.command}
            onChange={(event) => change(index, { command: event.target.value })}
            onBlur={() => save(rows)}
            className="min-w-0 flex-1 font-mono text-xs"
          />
          <Hint
            label="Remove"
            render={
              <button
                type="button"
                aria-label={`Remove ${row.name || "this command"}`}
                onClick={() => {
                  const rest = rows.filter((_, at) => at !== index);
                  setRows(rest);
                  save(rest);
                }}
                className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
              />
            }
          >
            <Trash2Icon />
          </Hint>
        </div>
      ))}
      <div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            setRows((current) => [...current, { name: "", command: "" }])
          }
        >
          <PlusIcon />
          Add command
        </Button>
      </div>
    </div>
  );
}
