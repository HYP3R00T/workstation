// Pick one of a few things by how they look (a theme, a font, a scene): cards on a grid, each with its preview on top,
// its name under it and a check on the chosen one.
import { cn } from "cn";
import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Cards to pick one from, in as many columns as fit. */
export function ChoiceGrid({
  label,
  min = 150,
  className,
  children,
}: {
  label: string;
  /** The narrowest a card gets, in px. */
  min?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("grid gap-2.5", className)}
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`,
      }}
    >
      {children}
    </div>
  );
}

/** One card in a ChoiceGrid: what it looks like, its name, a check when chosen; actions show on hover. */
export function ChoiceCard({
  name,
  detail,
  chosen,
  onChoose,
  preview,
  actions,
  disabled = false,
}: {
  name: string;
  detail?: string;
  chosen: boolean;
  onChoose: () => void;
  /** How it looks: drawn in the card's top, edge to edge inside a small margin. */
  preview: ReactNode;
  actions?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <div
      className={cn(
        "group/choice relative flex flex-col overflow-hidden rounded-xl bg-muted/40 ring-1 ring-transparent transition-shadow",
        chosen ? "ring-2 ring-primary" : "hover:ring-border",
        disabled && "opacity-55",
      )}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a card that is one choice of a radiogroup, as ARIA's radio pattern draws it; a native radio cannot hold the preview */}
      <button
        type="button"
        role="radio"
        aria-checked={chosen}
        aria-label={name}
        disabled={disabled}
        onClick={onChoose}
        className="flex flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex min-h-16 flex-col justify-center p-1.5 pb-0">
          {preview}
        </div>
        <div className="flex items-start gap-2 px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm break-words">{name}</span>
            {detail === undefined ? null : (
              <span className="block truncate text-xs text-muted-foreground">
                {detail}
              </span>
            )}
          </span>
          {chosen ? (
            <CheckIcon
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-primary"
            />
          ) : null}
        </div>
      </button>
      {actions === undefined ? null : (
        <div className="absolute top-1.5 right-1.5 flex gap-0.5 opacity-0 transition-opacity group-focus-within/choice:opacity-100 group-hover/choice:opacity-100">
          {actions}
        </div>
      )}
    </div>
  );
}
