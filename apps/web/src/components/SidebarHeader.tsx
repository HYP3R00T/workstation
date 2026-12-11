// The row at the top of a secondary sidebar: its actions on the right. The title is for screen readers only, because
// the active entry in the primary sidebar already names the area (information-architecture.md).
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
      <h2 className="sr-only">{title}</h2>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  );
}
