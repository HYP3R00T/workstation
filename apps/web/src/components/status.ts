// The connection state: the words for each, and its light (a StatusDot tone; it pulses while it is not settled).
import type { StatusTone } from "@workstation/ui";
import type { Status } from "@/state/core/connection.ts";

export const STATUS: Record<
  Status,
  { label: string; tone: StatusTone; pulse?: boolean }
> = {
  live: {
    label: "Connected to Core",
    tone: "success",
  },
  connecting: {
    label: "Connecting to Core…",
    tone: "warning",
    pulse: true,
  },
  offline: {
    label: "Core is not reachable, retrying…",
    tone: "danger",
    pulse: true,
  },
  "signed-out": {
    label: "Signed out",
    tone: "quiet",
  },
};
