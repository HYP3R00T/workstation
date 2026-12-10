// A theme as a small picture of the window in its colours, to choose from.
import type { Theme } from "@workstation/protocol/themes";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

export function ThemePreview({ theme }: { theme: Theme }) {
  const p = theme.palette;
  return (
    <div
      aria-hidden="true"
      className="flex h-20 gap-1 overflow-hidden rounded-md p-1"
      style={{ background: p.surface }}
    >
      <div className="flex w-1/4 flex-col gap-1 p-1">
        <span
          className="h-1.5 w-3/4 rounded-full"
          style={{ background: p.muted, opacity: 0.6 }}
        />
        <span className="h-2.5 rounded" style={{ background: p.raised }} />
        <span
          className="h-1.5 w-2/3 rounded-full"
          style={{ background: p.muted, opacity: 0.4 }}
        />
      </div>
      <div
        className="flex flex-1 flex-col gap-1.5 rounded p-1.5"
        style={{ background: p.base, border: `1px solid ${p.border}` }}
      >
        <span
          className="ml-auto h-2.5 w-1/2 rounded-full"
          style={{ background: p.raised }}
        />
        <span
          className="h-1.5 w-11/12 rounded-full"
          style={{ background: p.text, opacity: 0.8 }}
        />
        <span
          className="h-1.5 w-3/4 rounded-full"
          style={{ background: p.muted, opacity: 0.7 }}
        />
        <span
          className="mt-auto ml-auto h-2.5 w-5 rounded-full"
          style={{ background: p.accent }}
        />
      </div>
    </div>
  );
}

export function ThemeCard({
  theme,
  selected,
  custom,
  onSelect,
  actions,
}: {
  theme: Theme;
  selected: boolean;
  custom: boolean;
  onSelect: () => void;
  actions?: ReactNode;
}) {
  return (
    <div className="group relative">
      <button
        type="button"
        aria-pressed={selected}
        onClick={onSelect}
        className="flex w-full flex-col gap-2 rounded-lg border bg-background p-1.5 text-left outline-none transition-colors hover:border-ring/60 focus-visible:ring-3 focus-visible:ring-ring/30 aria-pressed:border-ring aria-pressed:ring-2 aria-pressed:ring-ring/30"
      >
        <ThemePreview theme={theme} />
        <span className="flex items-center gap-1.5 px-1 pb-0.5 text-xs">
          <span className="truncate font-medium">{theme.name}</span>
          {custom ? (
            <span className="rounded bg-muted px-1 text-[10px] text-muted-foreground">
              Yours
            </span>
          ) : null}
          {selected ? (
            <CheckIcon className="ml-auto size-3.5 shrink-0" />
          ) : null}
        </span>
      </button>
      {actions !== undefined ? (
        <div className="absolute top-2.5 right-2.5 flex gap-0.5 rounded-md bg-background/90 p-0.5 opacity-0 shadow-sm transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
