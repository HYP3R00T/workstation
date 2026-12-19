// A small word chip, such as a status or a kind beside a row's name.
import { cn } from "cn";
import type { ReactNode } from "react";
import { Hint } from "./Hint.tsx";

/** A small word chip in the status slot. */
export type ChipTone = "muted" | "accent" | "success" | "warning" | "danger";

export function Chip({
  children,
  tone = "muted",
  hint,
}: {
  children: ReactNode;
  tone?: ChipTone;
  /** What it means, on hover. */
  hint?: string | undefined;
}) {
  return (
    <Hint
      label={hint}
      render={
        <span
          className={cn(
            "inline-flex h-5 shrink-0 items-center gap-1 rounded-full px-2 text-xs whitespace-nowrap [&_svg]:size-3",
            tone === "muted" && "bg-muted text-muted-foreground",
            tone === "accent" && "bg-foreground/10 text-foreground",
            tone === "success" && "bg-success/12 text-success",
            tone === "warning" && "bg-warning/12 text-warning",
            tone === "danger" && "bg-destructive/10 text-destructive",
          )}
        />
      }
    >
      {children}
    </Hint>
  );
}
