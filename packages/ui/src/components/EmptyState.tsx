// What an area shows while it has nothing: one quiet icon, a line saying what goes here, and the action that fills
// it. "area" centres it in a whole pane; "tile" sits inside a card or tile with less space around it.

import { cn } from "cn";
import type { ReactNode } from "react";

export function EmptyState({
  icon,
  title,
  description,
  action,
  size = "area",
  className,
}: {
  /** Left out where a heading beside it already shows one. */
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  size?: "area" | "tile";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 text-center",
        size === "area" ? "flex-1 px-6 py-12" : "px-4 py-6",
        className,
      )}
    >
      {icon === undefined ? null : (
        <span
          className={cn(
            "grid place-items-center rounded-xl bg-muted/60 text-muted-foreground [&>svg]:shrink-0",
            size === "area"
              ? "size-10 [&>svg]:size-5"
              : "size-8 [&>svg]:size-4",
          )}
        >
          {icon}
        </span>
      )}
      <p className="text-sm font-medium">{title}</p>
      {description === undefined ? null : (
        <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
      )}
      {action === undefined ? null : <div className="mt-1">{action}</div>}
    </div>
  );
}
