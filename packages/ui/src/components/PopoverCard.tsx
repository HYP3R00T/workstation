// Standardized popover container with two intentional densities: `card` (rich controls) and `menu` (lists).
import { cn } from "cn";
import type { ReactNode } from "react";
import { PopoverContent } from "../ui/popover.tsx";

/**
 * Popover surface with consistent padding, gap, and optional header so popovers never invent
 * ad-hoc spacing per feature.
 */
export function PopoverCard({
  mode = "card",
  title,
  actions,
  side = "bottom",
  align = "start",
  sideOffset = 8,
  className,
  children,
}: {
  /** `card` uses `p-3 gap-3` for controls; `menu` uses `p-1 gap-0.5` for selectable lists. */
  mode?: "card" | "menu";
  title?: string;
  actions?: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <PopoverContent
      side={side}
      align={align}
      sideOffset={sideOffset}
      className={cn(
        mode === "menu" ? "w-64 gap-0.5 p-1" : "w-80 gap-3 p-3",
        className,
      )}
    >
      {title === undefined && actions === undefined ? null : (
        <div
          className={cn(
            "flex items-center gap-2",
            mode === "menu" && "px-2 py-1",
          )}
        >
          {title === undefined ? null : (
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground/80">
              {title}
            </span>
          )}
          {actions}
        </div>
      )}
      {children}
    </PopoverContent>
  );
}
