// The edge between two areas side by side: drag it, move it with the arrow keys, or press it twice to put it back.
import { cn } from "@workstation/ui";
import { useState } from "react";

const STEP = 16;

export function Sash({
  label,
  value,
  onDrag,
  onStep,
  onReset,
  gap = false,
}: {
  label: string;
  /** Where it is now, in percent, for screen readers. */
  value: number;
  /** The pointer is here now, in pixels of the window; `done` when it was let go. */
  onDrag: (x: number, done: boolean) => void;
  /** Moved by a key, by this many pixels. */
  onStep: (by: number) => void;
  onReset: () => void;
  /** It fills the space between two boxes, with a small line in the middle; else it lies on the line between two parts. */
  gap?: boolean;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a rule cannot be dragged
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (dragging) onDrag(event.clientX, false);
      }}
      onLostPointerCapture={(event) => {
        setDragging(false);
        onDrag(event.clientX, true);
      }}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const by = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key];
        if (by === undefined) return;
        event.preventDefault();
        onStep(by);
      }}
      className={cn(
        "group/sash relative z-10 shrink-0 cursor-col-resize touch-none outline-none",
        gap
          ? "grid w-2 place-items-center"
          : "w-px bg-border/70 after:absolute after:inset-y-0 after:-inset-x-1 focus-visible:bg-ring",
      )}
    >
      {gap ? (
        <span className="h-9 w-0.5 rounded-full bg-foreground/15 transition-colors duration-(--motion-duration) group-hover/sash:bg-foreground/40 group-focus-visible/sash:bg-ring" />
      ) : null}
      {/* A page in a frame would take the pointer while it is dragged over it. */}
      {dragging ? (
        <span className="fixed inset-0 z-50 cursor-col-resize" />
      ) : null}
    </div>
  );
}
