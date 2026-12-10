// The connection state as a coloured dot, and the words for each state.
import { cn } from "cn";
import type { Status } from "@/features/chat/use-conversation.ts";

export const STATUS: Record<
  Status,
  { label: string; short: string; dot: string }
> = {
  live: {
    label: "Connected to Core",
    short: "Connected",
    dot: "bg-emerald-500",
  },
  connecting: {
    label: "Connecting to Core…",
    short: "Connecting",
    dot: "bg-amber-400 animate-pulse",
  },
  offline: {
    label: "Core is not reachable, retrying…",
    short: "Offline",
    dot: "bg-red-500 animate-pulse",
  },
  "signed-out": {
    label: "Signed out",
    short: "Signed out",
    dot: "bg-zinc-400",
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
