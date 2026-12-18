// The bar at the top of a page in the main area: where you are, the current place last and in full weight, and the
// page's own actions at the right end. Every page has one, so moving between areas keeps the same frame.
import { cn } from "@workstation/ui";
import type { ReactNode } from "react";

export function Breadcrumb({
  trail,
  action,
}: {
  trail: ReactNode[];
  action?: ReactNode;
}) {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 px-4 text-sm">
      {trail.map((part, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a trail's places keep their order
          key={index}
          className={cn(
            "flex min-w-0 items-center gap-2",
            index === trail.length - 1
              ? "font-medium"
              : "shrink-0 text-muted-foreground",
          )}
        >
          {index === 0 ? null : (
            <span className="text-muted-foreground/60">/</span>
          )}
          <span className="truncate">{part}</span>
        </span>
      ))}
      {action === undefined ? null : (
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {action}
        </span>
      )}
    </header>
  );
}

/** A small keycap, for the key hints under a page. */
export function KeyCap({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-grid h-4 min-w-4 place-items-center rounded border border-border/70 px-1 font-sans text-[10px] leading-none">
      {children}
    </kbd>
  );
}
