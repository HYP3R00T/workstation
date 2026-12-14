// Unified top header + filter bar for secondary sidebars (Conversations, Preferences, Components) and list pages.
import { cn } from "cn";
import type { ReactNode } from "react";
import { FilterBox } from "./settings-parts.tsx";

/**
 * Consistent sidebar/list header with title, optional count pill, right-aligned actions,
 * and an optional integrated FilterBox below.
 */
export function FilterHeader({
  title,
  count,
  actions,
  filterValue,
  onFilterChange,
  filterPlaceholder = "Filter",
  className,
}: {
  title: string;
  count?: number | string;
  actions?: ReactNode;
  filterValue?: string;
  onFilterChange?: (next: string) => void;
  filterPlaceholder?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("flex shrink-0 flex-col gap-2 px-3 pt-2.5 pb-2", className)}
    >
      <div className="flex h-7 items-center gap-2">
        <span className="min-w-0 truncate text-sm font-semibold">{title}</span>
        {count === undefined ? null : (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-medium text-foreground/80 tabular-nums">
            {count}
          </span>
        )}
        {actions === undefined ? null : (
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {actions}
          </div>
        )}
      </div>
      {onFilterChange === undefined ? null : (
        <FilterBox
          label={filterPlaceholder}
          value={filterValue ?? ""}
          onChange={onFilterChange}
        />
      )}
    </div>
  );
}
