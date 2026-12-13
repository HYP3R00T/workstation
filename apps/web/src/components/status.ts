// The connection state: the words for each, and the colour of its 8px dot (`size-2 rounded-full`, green for connected from the theme's success colour).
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
