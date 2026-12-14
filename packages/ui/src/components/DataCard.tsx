// Unified card surface with header, direct status/switch slot, metadata chips, and hover-revealed maintenance actions.
import { cn } from "cn";
import type { ReactNode } from "react";

/**
 * Standard feature card (Schedules, Themes, etc.): consistent border, soft fill, readable disabled state,
 * and hover-revealed Edit/Delete actions so maintenance buttons don't clutter inactive cards.
 */
export function DataCard({
  title,
  description,
  headerAction,
  meta,
  hoverActions,
  dimmed = false,
  invalid = false,
  animated = true,
  className,
  children,
}: {
  title: string;
  description?: string;
  /** Direct header control (e.g. Switch or status badge). */
  headerAction?: ReactNode;
  /** Metadata chips or status line at the bottom left. */
  meta?: ReactNode;
  /** Secondary actions (Edit, Delete) revealed on hover/focus-within. */
  hoverActions?: ReactNode;
  dimmed?: boolean;
  invalid?: boolean;
  animated?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <article
      className={cn(
        "group/data-card flex w-full flex-col gap-3 rounded-lg border border-border/75 bg-card/50 p-4 shadow-[inset_0_1px_0_0_oklch(1_0_0/4%)] hover:border-border hover:bg-card/80",
        animated && "transition-colors duration-(--motion-duration)",
        dimmed && "opacity-75",
        invalid && "border-destructive/50 ring-1 ring-destructive/30",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {title}
        </h3>
        {headerAction}
      </div>
      {description === undefined ? null : (
        <p className="line-clamp-2 text-sm text-muted-foreground">
          {description}
        </p>
      )}
      {children}
      {meta === undefined && hoverActions === undefined ? null : (
        <div className="mt-auto flex items-center gap-2 pt-1">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {meta}
          </div>
          {hoverActions === undefined ? null : (
            <div
              className={cn(
                "flex shrink-0 items-center gap-0.5 opacity-0 group-hover/data-card:opacity-100 group-focus-within/data-card:opacity-100 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100",
                animated && "transition-opacity duration-(--motion-duration)",
              )}
            >
              {hoverActions}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
