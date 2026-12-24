// Dragging with a mouse, a pen or a finger, for every part that moves things: it starts once the pointer has moved a
// little, or a finger has rested, so a click stays a click and a list still scrolls. Escape ends it with nothing moved.
import type { PointerEvent as ReactPointerEvent } from "react";

const FAR_PX = 4;
const REST_MS = 250;

export type Drag = {
  /** It is a drag now, and no click. */
  begin?(): void;
  /** `dx` and `dy` are from where it began. */
  move(at: { x: number; y: number; dx: number; dy: number }): void;
  /** `kept` is false when it was given up. */
  end(kept: boolean): void;
};

export function startDrag(event: ReactPointerEvent, drag: Drag): void {
  if (event.button !== 0) return;
  const { clientX, clientY, pointerId } = event;
  const finger = event.pointerType === "touch";
  let on = false;
  const begin = () => {
    on = true;
    window.getSelection()?.removeAllRanges();
    drag.begin?.();
  };
  const move = (now: PointerEvent) => {
    if (now.pointerId !== pointerId) return;
    const dx = now.clientX - clientX;
    const dy = now.clientY - clientY;
    if (!on) {
      if (Math.hypot(dx, dy) < FAR_PX) return;
      // A finger that moves at once scrolls.
      if (finger) return stop(false);
      begin();
    }
    drag.move({ x: now.clientX, y: now.clientY, dx, dy });
  };
  const stop = (kept: boolean) => {
    clearTimeout(resting);
    for (const [name, listener] of listeners)
      window.removeEventListener(name, listener as EventListener, true);
    if (!on) return;
    // The click that ends a drag opens nothing.
    const quiet = (click: Event) => {
      click.preventDefault();
      click.stopPropagation();
    };
    window.addEventListener("click", quiet, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", quiet, true), 0);
    drag.end(kept);
  };
  const listeners: [string, (event: never) => void][] = [
    ["pointermove", move],
    ["pointerup", () => stop(true)],
    ["pointercancel", () => stop(false)],
    // The window's own, not that of a field in it.
    ["blur", (blur: Event) => blur.target === window && stop(false)],
    [
      "keydown",
      (key: KeyboardEvent) => {
        if (key.key !== "Escape") return;
        key.stopPropagation();
        stop(false);
      },
    ],
    ["selectstart", (select: Event) => select.preventDefault()],
    ["touchmove", (touch: Event) => on && touch.preventDefault()],
  ];
  for (const [name, listener] of listeners)
    window.addEventListener(name, listener as EventListener, {
      capture: true,
      passive: false,
    });
  const resting = finger ? setTimeout(begin, REST_MS) : undefined;
}
