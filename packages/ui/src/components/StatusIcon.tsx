// The one way to show the state of a piece of work, in two forms: the icon (16px, a circle with the state's sign inside)
// where the mark alone has to tell which of ten states it is, and the dot (8px) in lists, tabs and beside a label. The
// dot says less: grey and breathing while it works, blue when it needs the person, red when it failed. Only Working
// moves. Quiet states are grey and hollow.
// StatusDot is the dot on its own, by tone, for lights that are not work: a connection, a tool found on the PATH.
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleEllipsisIcon,
  CirclePlayIcon,
  CircleStopIcon,
  CircleXIcon,
  ClockIcon,
  LoaderCircleIcon,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../lib/utils.ts";

export type Status =
  | "working"
  | "waiting"
  | "parked"
  | "queued"
  | "failed"
  | "new"
  | "stopped"
  | "done"
  | "awake"
  | "asleep";

export type StatusTone =
  | "info"
  | "warning"
  | "danger"
  | "review"
  | "success"
  | "quiet";

export type StatusStyle = {
  /** Its name in words, for labels and tooltips. */
  label: string;
  icon: LucideIcon;
  tone: StatusTone;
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
    tone: "info",
    text: "text-info",
    tint: "bg-info/10",
    solid: "bg-info text-background",
  },
  waiting: {
    label: "Waiting on you",
    icon: CircleAlertIcon,
    tone: "warning",
    text: "text-warning",
    tint: "bg-warning/10",
    solid: "bg-warning text-background",
  },
  parked: {
    label: "Answer later",
    icon: ClockIcon,
    tone: "quiet",
    text: "text-muted-foreground",
    tint: "bg-muted/60",
    solid: "bg-muted text-muted-foreground",
  },
  queued: {
    label: "Waiting its turn",
    icon: CircleEllipsisIcon,
    tone: "quiet",
    text: "text-muted-foreground",
    tint: "bg-muted/60",
    solid: "bg-muted text-muted-foreground",
  },
  failed: {
    label: "Failed",
    icon: CircleXIcon,
    tone: "danger",
    text: "text-destructive",
    tint: "bg-destructive/10",
    solid: "bg-destructive text-background",
  },
  new: {
    label: "Ready for review",
    icon: CircleDotIcon,
    tone: "review",
    text: "text-review",
    tint: "bg-review/10",
    solid: "bg-review text-background",
  },
  stopped: {
    label: "Stopped",
    icon: CircleStopIcon,
    tone: "quiet",
    text: "text-muted-foreground",
    tint: "bg-muted/60",
    solid: "bg-muted text-muted-foreground",
  },
  done: {
    label: "Done",
    icon: CircleCheckIcon,
    tone: "success",
    text: "text-success",
    tint: "bg-muted/40",
    solid: "bg-muted text-muted-foreground",
  },
  awake: {
    label: "Awake",
    icon: CirclePlayIcon,
    tone: "success",
    text: "text-success",
    tint: "bg-success/10",
    solid: "bg-success text-background",
  },
  asleep: {
    label: "Asleep",
    icon: CircleDashedIcon,
    tone: "quiet",
    text: "text-muted-foreground",
    tint: "bg-muted/40",
    solid: "bg-muted text-muted-foreground",
  },
};

const TONE: Record<StatusTone, string> = {
  info: "text-info",
  warning: "text-warning",
  danger: "text-destructive",
  review: "text-review",
  success: "text-success",
  quiet: "text-muted-foreground",
};

/**
 * An 8px light in a tone: filled, hollow for a quiet tone that stands still, and breathing while `pulse` (something is
 * under way), or steady where less motion is asked for. Sits centred in a 16px box so it lines up with icons in rows.
 */
export function StatusDot({
  tone,
  pulse = false,
  label,
  className,
}: {
  tone: StatusTone;
  pulse?: boolean;
  /** Read out by screen readers; leave out where the words beside it say it. */
  label?: string | undefined;
  className?: string;
}) {
  return (
    <span
      {...(label === undefined
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label })}
      className={cn(
        "grid size-4 shrink-0 place-items-center",
        TONE[tone],
        className,
      )}
    >
      <span
        className={cn(
          "block size-2 rounded-full",
          tone === "quiet" && !pulse
            ? "border-[1.5px] border-current"
            : "bg-current",
          pulse && "animate-breathe motion-reduce:animate-none",
        )}
      />
    </span>
  );
}

/** Where the dot of a state differs from its icon: blue is kept for what needs the person, and work is grey. */
const DOT: Partial<Record<Status, { tone: StatusTone; label: string }>> = {
  working: { tone: "quiet", label: "Working" },
  waiting: { tone: "info", label: "Needs you" },
  new: { tone: "info", label: "New answer" },
};

/** A state's mark: the icon by default, or the `dot` of lists, tabs and labels. */
export function StatusIcon({
  status,
  dot = false,
  label,
  className,
}: {
  status: Status;
  dot?: boolean;
  /** Read out by screen readers and shown nowhere else; the state's name when left out. */
  label?: string | undefined;
  className?: string;
}) {
  const style = STATUS[status];
  if (dot)
    return (
      <StatusDot
        tone={DOT[status]?.tone ?? style.tone}
        pulse={status === "working"}
        label={label ?? DOT[status]?.label ?? style.label}
        {...(className === undefined ? {} : { className })}
      />
    );
  const Icon = style.icon;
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
