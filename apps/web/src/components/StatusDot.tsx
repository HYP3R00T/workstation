// The connection state as a dot in the theme's own colours (green for connected, from the theme's success colour), and the words for each state.
import { cn } from "cn";
import type { Status } from "@/features/chat/use-conversation.ts";

export const STATUS: Record<
  Status,
  { label: string; short: string; dot: string }
> = {
  live: {
    label: "Connected to Core",
    short: "Connected",
    dot: "bg-success",
  },
  connecting: {
    label: "Connecting to Core…",
    short: "Connecting",
    dot: "bg-warning animate-pulse",
  },
  offline: {
    label: "Core is not reachable, retrying…",
    short: "Offline",
    dot: "bg-destructive animate-pulse",
  },
  "signed-out": {
    label: "Signed out",
    short: "Signed out",
    dot: "bg-muted-foreground/50",
  },
};

export function StatusDot({
  status,
  className,
}: {
  status: Status;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full",
        STATUS[status].dot,
        className,
      )}
    />
  );
}
