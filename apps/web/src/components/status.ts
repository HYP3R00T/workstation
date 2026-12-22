// The connection state: the words for each, and its light (a StatusDot tone; it pulses while it is not settled).
import type { StatusTone } from "@workstation/ui";
import type { Status } from "@/features/chat/conversation-state.ts";

export const STATUS: Record<
  Status,
  { label: string; short: string; tone: StatusTone; pulse?: boolean }
> = {
  live: {
    label: "Connected to Core",
    short: "Connected",
    tone: "success",
  },
  connecting: {
    label: "Connecting to Core…",
    short: "Connecting",
    tone: "warning",
    pulse: true,
  },
  offline: {
    label: "Core is not reachable, retrying…",
    short: "Offline",
    tone: "danger",
    pulse: true,
  },
  "signed-out": {
    label: "Signed out",
    short: "Signed out",
    tone: "quiet",
  },
};
