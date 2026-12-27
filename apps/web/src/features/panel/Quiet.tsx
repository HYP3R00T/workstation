import type { ReactNode } from "react";

/** One dim line where there is nothing to show. */
export function Quiet({ children }: { children: ReactNode }) {
  return (
    <p className="py-6 text-center text-xs text-muted-foreground">{children}</p>
  );
}
