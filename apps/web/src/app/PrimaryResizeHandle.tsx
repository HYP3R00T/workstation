// The primary sidebar's edge: drag it to resize the sidebar, between a minimum and a maximum; drag it far enough
// in to shrink the sidebar to its icon rail, or out from the rail to expand it. A click toggles, as shadcn's rail
// does. With the keyboard: the arrow keys resize, Enter toggles.
import { type KeyboardEvent, type PointerEvent, useRef } from "react";
import { useSidebar } from "@/components/ui/sidebar.tsx";
import { PRIMARY_WIDTH, useShell } from "./shell.tsx";

const RAIL = 48;

export function PrimaryResizeHandle() {
  const shell = useShell();
  const sidebar = useSidebar();
  const drag = useRef<{ x: number; width: number; moved: boolean }>(undefined);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      x: event.clientX,
      width: sidebar.open ? shell.primaryWidth : RAIL,
      moved: false,
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (start === undefined) return;
    const dx = event.clientX - start.x;
    if (Math.abs(dx) > 3) start.moved = true;
    if (!start.moved) return;
    const width = start.width + dx;
    if (!sidebar.open) {
      if (width > RAIL + 40) {
        sidebar.setOpen(true);
        shell.resizePrimary(width, false);
      }
      return;
    }
    if (width < PRIMARY_WIDTH.min - 60) {
      sidebar.setOpen(false);
      return;
    }
    shell.resizePrimary(width, false);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    drag.current = undefined;
    if (start === undefined) return;
    if (!start.moved) {
      sidebar.toggleSidebar();
      return;
    }
    shell.resizePrimary(
      sidebar.open ? start.width + event.clientX - start.x : shell.primaryWidth,
      true,
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      sidebar.toggleSidebar();
      return;
    }
    const step =
      event.key === "ArrowRight" ? 16 : event.key === "ArrowLeft" ? -16 : 0;
    if (step === 0) return;
    event.preventDefault();
    if (!sidebar.open) {
      if (step > 0) sidebar.setOpen(true);
      return;
    }
    shell.resizePrimary(shell.primaryWidth + step, true);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a resize handle.
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the sidebar"
      aria-controls="sidebar-primary"
      aria-valuemin={PRIMARY_WIDTH.min}
      aria-valuemax={PRIMARY_WIDTH.max}
      aria-valuenow={sidebar.open ? shell.primaryWidth : RAIL}
      tabIndex={0}
      title="Drag to resize, click to shrink or expand"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        drag.current = undefined;
      }}
      onKeyDown={onKeyDown}
      className="absolute inset-y-0 -right-2 z-20 hidden w-4 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 hover:after:bg-sidebar-border focus-visible:after:bg-ring md:block"
    />
  );
}
