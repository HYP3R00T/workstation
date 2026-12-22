import type { ReactNode } from "react";

/** The line a widget shows when it has nothing to list. */
export function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
