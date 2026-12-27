// The rounded box that a tab's content sits in, on the frame of the window.
import { cn } from "@workstation/ui";
import type { ComponentProps } from "react";

export function Box({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "relative min-w-0 overflow-hidden rounded-[14px] border border-border/70 bg-background max-sm:rounded-none max-sm:border-x-0",
        className,
      )}
      {...props}
    />
  );
}
