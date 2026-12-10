// The title row at the top of a sidebar, with its actions on the right.
import type { ReactNode } from "react";

export function SidebarHeader({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-2 pr-1.5 pl-3">
      <h2 className="truncate text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h2>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  );
}
