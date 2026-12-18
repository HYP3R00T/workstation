// The one way to show what a piece of work is doing. Each state owns a colour and an icon, and the same pair is used
// in the sidebar, the worker tray, the Board and the Overview, so a glance is enough. Colour means state and nothing
// else: blue is working, amber waits on you (the only warm, filled mark), red failed, violet is a result waiting for
// your eyes, a green tick is done; grey is quiet, and a moon is a studio asleep.
import {
  CheckIcon,
  CircleIcon,
  LoaderCircleIcon,
  type LucideIcon,
  MoonIcon,
} from "lucide-react";
import { cn } from "../lib/utils.ts";

export type Status =
  | "working"
  | "waiting"
  | "failed"
  | "new"
  | "stopped"
  | "done"
  | "asleep";

export type StatusStyle = {
  /** Its name in words, for labels and tooltips. */
  label: string;
  icon: LucideIcon;
  /** Text and icon colour. */
  text: string;
  /** A soft fill behind a tile, card or chip of this state. */
  tint: string;
  /** A solid fill for a count badge, with text that reads on it. */
  solid: string;
};

export const STATUS: Record<Status, StatusStyle> = {
  working: {
    label: "Working",
    icon: LoaderCircleIcon,
    text: "text-info",
    tint: "bg-info/10",
    solid: "bg-info text-background",
  },
  waiting: {
    label: "Waiting on you",
    icon: CircleIcon,
    text: "text-warning",
    tint: "bg-warning/10",
    solid: "bg-warning text-background",
  },
  failed: {
    label: "Failed",
    icon: CircleIcon,
    text: "text-destructive",
    tint: "bg-destructive/10",
    solid: "bg-destructive text-background",
  },
  new: {
    label: "Ready for review",
    icon: CircleIcon,
    text: "text-review",
    tint: "bg-review/10",
    solid: "bg-review text-background",
  },
  stopped: {
    label: "Stopped",
    icon: CircleIcon,
    text: "text-muted-foreground",
    tint: "bg-muted/60",
    solid: "bg-muted text-muted-foreground",
  },
  done: {
    label: "Done",
    icon: CheckIcon,
    text: "text-success",
    tint: "bg-muted/40",
    solid: "bg-muted text-muted-foreground",
  },
  asleep: {
    label: "Asleep",
    icon: MoonIcon,
    text: "text-muted-foreground",
    tint: "bg-muted/40",
    solid: "bg-muted text-muted-foreground",
  },
};

/** The states drawn as a dot: filled for needs-you and failed, a ring for review and idle. */
const DOTS: Partial<Record<Status, "filled" | "ring">> = {
  waiting: "filled",
  failed: "filled",
  new: "ring",
  stopped: "ring",
};

/**
 * A state's mark in its colour, one per state everywhere: a filled amber dot waits on you, a spinner works, a violet
 * ring waits for review, a green tick is done, a filled red dot failed, an empty ring is idle, a moon is asleep.
 */
export function StatusIcon({
  status,
  label,
  className,
}: {
  status: Status;
  /** Read out by screen readers and shown nowhere else; the state's name when left out. */
  label?: string;
  className?: string;
}) {
  const style = STATUS[status];
  const Icon = style.icon;
  const dot = DOTS[status];
  if (dot !== undefined)
    return (
      <span
        role="img"
        aria-label={label ?? style.label}
        className={cn(
          "grid size-4 shrink-0 place-items-center",
          style.text,
          className,
        )}
      >
        <span
          className={cn(
            "block size-2 rounded-full",
            dot === "filled" ? "bg-current" : "border-[1.5px] border-current",
          )}
        />
      </span>
    );
  return (
    <Icon
      role="img"
      aria-label={label ?? style.label}
      className={cn(
        "size-4 shrink-0",
        style.text,
        status === "working" && "animate-spin",
        className,
      )}
    />
  );
}
