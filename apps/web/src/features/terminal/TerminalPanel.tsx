// The terminal panel under the main area: the owner's shells on Core's machine, one tab each. A new one starts in the
// open conversation's folder (its worker checkout, or its project's first folder), else the owner's home. Shells keep
// running when the panel is hidden or the page reloads, until closed here or Core stops. The Run menu runs one of the
// project's saved commands in a terminal of its own.
import type { SavedCommand, TerminalInfo } from "@workstation/protocol";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Hint,
} from "@workstation/ui";
import { PlayIcon, PlusIcon, SquareTerminalIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Run, runInTerminal, setTerminalOpen, takeRuns } from "./panel.ts";
import { TerminalView } from "./TerminalView.tsx";

const ICON_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4";

/** The first read of Core's shells while it is under way. */
let opening: Promise<void> | undefined;

function folderName(path: string): string {
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

export function TerminalPanel({
  cwd,
  commands,
}: {
  cwd: string | undefined;
  /** The open conversation's project's saved commands, for the Run menu. */
  commands: readonly SavedCommand[];
}) {
  const [shells, setShells] = useState<TerminalInfo[]>();
  const [shown, setShown] = useState<string>();
  const [error, setError] = useState<string>();

  const create = useCallback(
    async (run?: Run) => {
      setError(undefined);
      const where = run === undefined ? cwd : run.cwd;
      const response = await fetch("/api/terminals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...(where === undefined ? {} : { cwd: where }),
          cols: 100,
          rows: 24,
          ...(run === undefined
            ? {}
            : { run: { command: run.command, title: run.title } }),
        }),
      }).catch(() => undefined);
      if (response?.ok !== true) {
        const body = (await response?.json().catch(() => undefined)) as
          | { error?: string }
          | undefined;
        setError(body?.error ?? "The terminal could not start.");
        return;
      }
      const made = (await response.json()) as TerminalInfo;
      setShells((current) => [...(current ?? []), made]);
      setShown(made.id);
    },
    [cwd],
  );

  // The shells Core already runs; with none (and no saved command asked for), the panel opens one. Once, though React
  // may run this twice.
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once when the panel opens
  useEffect(() => {
    if (opening !== undefined) return;
    opening = fetch("/api/terminals")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: { terminals: TerminalInfo[] } | undefined) => {
        const found = body?.terminals ?? [];
        setShells((current) => [
          ...found,
          ...(current ?? []).filter(
            (item) => !found.some((other) => other.id === item.id),
          ),
        ]);
        if (found.length === 0 && !asked.current) void create();
        else if (found.length > 0)
          setShown((current) => current ?? found.at(-1)?.id);
      })
      .finally(() => {
        opening = undefined;
      });
  }, []);
  // Saved commands asked for from anywhere (the Run menu, the palette) each open a terminal of their own.
  const asked = useRef(false);
  useEffect(
    () =>
      takeRuns((run) => {
        asked.current = true;
        void create(run);
      }),
    [create],
  );

  const close = (id: string) => {
    void fetch(`/api/terminals/${id}`, { method: "DELETE" });
    const rest = (shells ?? []).filter((item) => item.id !== id);
    setShells(rest);
    if (shown === id) setShown(rest.at(-1)?.id);
    if (rest.length === 0) setTerminalOpen(false);
  };

  return (
    <section
      aria-label="Terminal"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <div className="flex h-9 shrink-0 items-center gap-0.5 border-t border-border/50 px-2">
        <SquareTerminalIcon className="mr-1 size-4 shrink-0 text-muted-foreground" />
        <div
          role="tablist"
          aria-label="Terminals"
          className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
        >
          {(shells ?? []).map((shell) => (
            <Hint
              key={shell.id}
              label={`${shell.shell} in ${shell.cwd}`}
              render={
                <div
                  role="tab"
                  tabIndex={shell.id === shown ? 0 : -1}
                  aria-selected={shell.id === shown}
                  onClick={() => setShown(shell.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") setShown(shell.id);
                  }}
                  onAuxClick={(event) => {
                    if (event.button === 1) close(shell.id);
                  }}
                  className={cn(
                    "group flex h-7 max-w-48 shrink-0 cursor-default items-center gap-1 rounded-md pr-0.5 pl-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    shell.id === shown
                      ? "bg-muted/60 text-foreground"
                      : "text-muted-foreground hover:bg-muted/30",
                    shell.exitCode !== undefined && "line-through",
                  )}
                />
              }
            >
              <span className="min-w-0 truncate">
                {shell.title ?? `${shell.shell} · ${folderName(shell.cwd)}`}
              </span>
              <Hint
                label="Close"
                render={
                  <button
                    type="button"
                    aria-label={`Close ${shell.title ?? `${shell.shell} in ${folderName(shell.cwd)}`}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      close(shell.id);
                    }}
                    className={cn(
                      "flex size-5 items-center justify-center rounded-sm hover:bg-muted [&_svg]:size-3",
                      shell.id === shown
                        ? ""
                        : "opacity-0 group-hover:opacity-100",
                    )}
                  />
                }
              >
                <XIcon />
              </Hint>
            </Hint>
          ))}
        </div>
        {commands.length === 0 ? null : (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Hint
                  label="Run a saved command"
                  render={
                    <button
                      type="button"
                      aria-label="Run a saved command"
                      className={ICON_BUTTON}
                    />
                  }
                />
              }
            >
              <PlayIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              {commands.map((item) => (
                <DropdownMenuItem
                  key={item.name}
                  onClick={() =>
                    runInTerminal({
                      command: item.command,
                      title: item.name,
                      cwd,
                    })
                  }
                >
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="ml-auto max-w-40 truncate pl-3 font-mono text-xs text-muted-foreground">
                    {item.command}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Hint
          label="New terminal"
          render={
            <button
              type="button"
              aria-label="New terminal"
              onClick={() => void create()}
              className={ICON_BUTTON}
            />
          }
        >
          <PlusIcon />
        </Hint>
        <Hint
          label="Hide the terminal (it keeps running)"
          render={
            <button
              type="button"
              aria-label="Hide the terminal"
              onClick={() => setTerminalOpen(false)}
              className={ICON_BUTTON}
            />
          }
        >
          <XIcon />
        </Hint>
      </div>
      {error === undefined ? null : (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="min-h-0 flex-1">
        {(shells ?? []).map((shell) => (
          <TerminalView
            key={shell.id}
            id={shell.id}
            shown={shell.id === shown}
            onExit={(exitCode) =>
              setShells((current) =>
                current?.map((item) =>
                  item.id === shell.id ? { ...item, exitCode } : item,
                ),
              )
            }
          />
        ))}
      </div>
    </section>
  );
}
