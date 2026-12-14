// Unified interactive row with intentional hover-only vs. direct actions, keeping trailing controls vertically aligned.
import { cn } from "cn";
import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";

/**
 * Compact, background-free icon action for dense list rows (e.g. Delete, Edit).
 * Keeps a styled Tooltip and `aria-label`, while changing only icon color on hover instead of drawing a box.
 */
export function RowAction({
  label,
  destructive = false,
  onClick,
  children,
  className,
}: {
  label: string;
  destructive?: boolean;
  onClick?: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            onClick={(event) => {
              event.stopPropagation();
              onClick?.();
            }}
            className={cn(
              "inline-flex size-5 shrink-0 items-center justify-center rounded-sm bg-transparent text-muted-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring [&_svg:not([class*='size-'])]:size-3",
              destructive ? "hover:text-destructive" : "hover:text-foreground",
              className,
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Standard list row: leading icon, title/subtitle, optional badges, hover-revealed actions (Edit, Delete),
 * and always-visible direct actions (Switch, status).
 */
export function ListRow({
  icon,
  title,
  subtitle,
  badges,
  hoverActions,
  actions,
  selected = false,
  disabled = false,
  dense = false,
  animated = true,
  onClick,
  className,
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  badges?: ReactNode;
  /** Actions revealed on hover/focus (e.g. Edit, Copy, Delete). */
  hoverActions?: ReactNode;
  /** Always-visible direct controls (e.g. Switch, primary action). */
  actions?: ReactNode;
  selected?: boolean;
  disabled?: boolean;
  /** Compact height for dense sidebar lists (`min-h-8 py-1` instead of `min-h-10 py-1.5`). */
  dense?: boolean;
  animated?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const content = (
    <>
      {icon === undefined ? null : (
        <span className="flex shrink-0 items-center text-muted-foreground [&_svg:not([class*='size-'])]:size-4">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{title}</span>
          {badges}
        </div>
        {subtitle === undefined ? null : (
          <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
        )}
      </div>
    </>
  );

  return (
    <div
      data-selected={selected || undefined}
      className={cn(
        "group/list-row flex items-center gap-2 rounded-md px-2",
        dense ? "min-h-7 py-0.5" : "min-h-9 gap-2.5 px-2.5 py-1.5",
        animated && "transition-colors duration-(--motion-duration)",
        selected
          ? "bg-muted text-foreground"
          : "hover:bg-muted/50 text-foreground",
        disabled && "opacity-50",
        className,
      )}
    >
      {onClick === undefined ? (
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {content}
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={onClick}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {content}
        </button>
      )}
      {hoverActions === undefined ? null : (
        <div
          className={cn(
            "flex shrink-0 items-center gap-0.5 opacity-0 group-hover/list-row:opacity-100 group-focus-within/list-row:opacity-100 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100",
            animated && "transition-opacity duration-(--motion-duration)",
          )}
        >
          {hoverActions}
        </div>
      )}
      {actions === undefined ? null : (
        <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
      )}
    </div>
  );
}
