// One readout of the status bar: a button that opens the screen behind it, and a pop-up with the facts that explain it.
// The pop-up opens on hover and on keyboard focus and stays while the pointer is inside. Arrow Up moves the focus into
// it, and Escape closes it.
import {
  cn,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  keyboardMoved,
} from "@workstation/ui";
import { type ReactNode, useRef, useState } from "react";

/** The look of everything in the bar that can be clicked. */
export const SEGMENT =
  "flex h-6 shrink-0 items-center gap-1.5 rounded-md px-1.5 tabular-nums outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-foreground/8 data-popup-open:text-foreground";

export function Readout({
  title,
  onClick,
  className,
  align = "start",
  popup,
  children,
}: {
  /** What the pop-up is about, for screen readers. */
  title: string;
  onClick: () => void;
  className?: string;
  align?: "start" | "end";
  /** Drawn only while it is open. Its `close` is for a row that leaves for another screen. */
  popup: (close: () => void) => ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  return (
    <HoverCard
      open={open}
      onOpenChange={(next, { reason }) => {
        if (next && reason === "trigger-focus" && !keyboardMoved()) return;
        setOpen(next);
      }}
    >
      <HoverCardTrigger
        delay={150}
        closeDelay={150}
        render={
          <button
            ref={trigger}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            className={cn(SEGMENT, className)}
            onClick={() => {
              close();
              onClick();
            }}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" || !open) return;
              event.preventDefault();
              (
                card.current?.querySelector<HTMLElement>("button, a") ??
                card.current
              )?.focus();
            }}
          />
        }
      >
        {children}
      </HoverCardTrigger>
      <HoverCardContent
        ref={card}
        side="top"
        align={align}
        sideOffset={6}
        role="dialog"
        aria-label={title}
        tabIndex={-1}
        className="max-h-(--available-height) w-80 overflow-y-auto text-xs"
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          close();
          trigger.current?.focus();
        }}
        onBlur={(event) => {
          const to = event.relatedTarget;
          if (
            to !== null &&
            to !== trigger.current &&
            !event.currentTarget.contains(to)
          )
            close();
        }}
      >
        {popup(close)}
      </HoverCardContent>
    </HoverCard>
  );
}

/** A pop-up's first line: what it is about, and over how long. */
export function PopupHeader({
  title,
  aside,
}: {
  title: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 truncate text-sm font-medium">{title}</span>
      {aside === undefined ? null : (
        <span className="shrink-0 text-muted-foreground">{aside}</span>
      )}
    </div>
  );
}

/** A thin bar filled to a share from 0 to 1. */
export function ThinBar({
  share,
  warn = false,
}: {
  share: number;
  warn?: boolean;
}) {
  return (
    <div className="h-1 overflow-hidden rounded-full bg-foreground/10">
      <div
        className={cn(
          "h-full rounded-full",
          warn ? "bg-warning" : "bg-foreground/60",
        )}
        style={{ width: `${Math.min(1, Math.max(0, share)) * 100}%` }}
      />
    </div>
  );
}
