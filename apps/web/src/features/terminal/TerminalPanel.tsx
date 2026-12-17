// The terminal panel under the main area: the owner's shells on Core's machine, one tab each. A new one starts in the
// open conversation's folder (its worker checkout, or its project's first folder), else the owner's home. Shells keep
// running when the panel is hidden or the page reloads, until closed here or Core stops.
import type { TerminalInfo } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { PlusIcon, SquareTerminalIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { setTerminalOpen } from "./panel.ts";
import { TerminalView } from "./TerminalView.tsx";

const ICON_BUTTON =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4";

/** The first read of Core's shells while it is under way. */
let opening: Promise<void> | undefined;

function folderName(path: string): string {
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

export function TerminalPanel({ cwd }: { cwd: string | undefined }) {
  const [shells, setShells] = useState<TerminalInfo[]>();
  const [shown, setShown] = useState<string>();
  const [error, setError] = useState<string>();

  const create = useCallback(async () => {
    setError(undefined);
    const response = await fetch("/api/terminals", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(cwd === undefined ? {} : { cwd }),
        cols: 100,
        rows: 24,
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
  }, [cwd]);

  // The shells Core already runs; with none, the panel opens one (once, though React may run this twice).
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once when the panel opens
  useEffect(() => {
    if (opening !== undefined) return;
    opening = fetch("/api/terminals")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: { terminals: TerminalInfo[] } | undefined) => {
        const found = body?.terminals ?? [];
        setShells(found);
        if (found.length === 0) void create();
        else setShown(found.at(-1)?.id);
      })
      .finally(() => {
        opening = undefined;
      });
  }, []);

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
            <div
              key={shell.id}
              role="tab"
              tabIndex={shell.id === shown ? 0 : -1}
              aria-selected={shell.id === shown}
              title={`${shell.shell} in ${shell.cwd}`}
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
            >
              <span className="min-w-0 truncate">
                {shell.shell} · {folderName(shell.cwd)}
              </span>
              <button
                type="button"
                aria-label={`Close ${shell.shell} in ${folderName(shell.cwd)}`}
                title="Close"
                onClick={(event) => {
                  event.stopPropagation();
                  close(shell.id);
                }}
                className={cn(
                  "flex size-5 items-center justify-center rounded-sm hover:bg-muted [&_svg]:size-3",
                  shell.id === shown ? "" : "opacity-0 group-hover:opacity-100",
                )}
              >
                <XIcon />
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          aria-label="New terminal"
          title="New terminal"
          onClick={() => void create()}
          className={ICON_BUTTON}
        >
          <PlusIcon />
        </button>
        <button
          type="button"
          aria-label="Hide the terminal"
          title="Hide the terminal (it keeps running)"
          onClick={() => setTerminalOpen(false)}
          className={ICON_BUTTON}
        >
          <XIcon />
        </button>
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
