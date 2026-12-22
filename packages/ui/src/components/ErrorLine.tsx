// What went wrong, in one line where it happened, read out by screen readers. Nothing at all when nothing did.
import type { ReactNode } from "react";
import { cn } from "../lib/utils.ts";

export function ErrorLine({
  children,
  className,
}: {
  children: ReactNode;
  /** Padding and size, where the default small text does not fit. */
  className?: string;
}) {
  if (children === undefined || children === null || children === false)
    return null;
  return (
    <p role="alert" className={cn("text-xs text-destructive", className)}>
      {children}
    </p>
  );
}
