import type { ReactNode } from "react";
import { Hint } from "./Hint.tsx";

/** The strip above a page's content: a quiet count on the left, the page's controls on the right in a fixed order. */
export function PageBar({
  count,
  countLabel,
  children,
}: {
  count?: number | string | undefined;
  /** What the count counts, for the tooltip and screen readers. */
  countLabel?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-9 items-center gap-2 pb-1">
      {count === undefined ? null : (
        <Hint
          label={countLabel}
          render={
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-muted px-2 text-xs font-medium text-foreground/80 tabular-nums" />
          }
        >
          {count}
        </Hint>
      )}
      <div className="ml-auto flex items-center gap-1">{children}</div>
    </div>
  );
}
