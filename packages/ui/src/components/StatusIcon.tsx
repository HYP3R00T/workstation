// The one way to show what a piece of work is doing. Each state owns a colour and an icon, and the same pair is used
// in the sidebar, the worker tray, the Board and the Overview, so a glance is enough. Colour means state and nothing
// else: blue is working, amber waits on you, red failed, green is a result you have not read; grey is quiet.
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleHelpIcon,
  CircleStopIcon,
  LoaderCircleIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../lib/utils.ts";

export type Status =
  | "working"
  | "waiting"
  | "failed"
  | "new"
  | "stopped"
  | "done";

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
    icon: CircleHelpIcon,
    text: "text-warning",
    tint: "bg-warning/10",
    solid: "bg-warning text-background",
  },
  failed: {
    label: "Failed",
    icon: CircleAlertIcon,
    text: "text-destructive",
    tint: "bg-destructive/10",
    solid: "bg-destructive text-background",
  },
  new: {
    label: "New result",
    icon: CircleCheckIcon,
    text: "text-success",
    tint: "bg-success/10",
    solid: "bg-success text-background",
  },
  stopped: {
    label: "Stopped",
    icon: CircleStopIcon,
    text: "text-muted-foreground",
    tint: "bg-muted/60",
    solid: "bg-muted text-muted-foreground",
  },
  done: {
    label: "Done",
    icon: CircleCheckIcon,
    text: "text-muted-foreground/60",
    tint: "bg-muted/40",
    solid: "bg-muted text-muted-foreground",
  },
};

/** A state's icon in its colour: spinning while working, pulsing while it waits on you. */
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
  return (
    <Icon
      role="img"
      aria-label={label ?? style.label}
      className={cn(
        "size-4 shrink-0",
        style.text,
        status === "working" && "animate-spin",
        status === "waiting" && "animate-pulse",
        className,
      )}
    />
  );
}
