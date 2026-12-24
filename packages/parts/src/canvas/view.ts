// What of the canvas is in view: moved by the wheel, closer with Ctrl and the wheel.
import { type RefObject, useEffect, useRef, useState } from "react";
import { around, type CanvasItem } from "../canvas-items.ts";

const near = (scale: number) => Math.min(4, Math.max(0.1, scale));

export function useView(
  root: RefObject<HTMLElement | null>,
  items: readonly CanvasItem[],
) {
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  /** The place on the canvas under a point of the window. */
  const at = (x: number, y: number) => {
    const place = root.current?.getBoundingClientRect();
    return {
      x: (x - (place?.left ?? 0) - view.x) / view.scale,
      y: (y - (place?.top ?? 0) - view.y) / view.scale,
    };
  };
  /** Zooms with the place at `x` and `y` of the view staying where it is. */
  const scaleBy = useRef((times: number, x: number, y: number) =>
    setView((now) => {
      const scale = near(now.scale * times);
      const by = scale / now.scale;
      return { x: x - (x - now.x) * by, y: y - (y - now.y) * by, scale };
    }),
  );
  const scaleTo = (scale: number, x: number, y: number) =>
    scaleBy.current(scale / view.scale, x, y);
  const showAll = () => {
    const all = around(items);
    const place = root.current?.getBoundingClientRect();
    if (all === undefined || place === undefined)
      return setView({ x: 0, y: 0, scale: 1 });
    const scale = Math.min(
      1.5,
      (place.width - 96) / Math.max(1, all.w),
      (place.height - 144) / Math.max(1, all.h),
    );
    const by = Math.max(0.1, scale);
    setView({
      x: place.width / 2 - (all.x + all.w / 2) * by,
      y: place.height / 2 - (all.y + all.h / 2) * by,
      scale: by,
    });
  };
  // What is there already is in view when it opens.
  const seen = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the first things are there
  useEffect(() => {
    if (seen.current || items.length === 0) return;
    seen.current = true;
    showAll();
  }, [items]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the element stays the same
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const place = element.getBoundingClientRect();
      const [x, y] = [event.clientX - place.left, event.clientY - place.top];
      if (event.ctrlKey || event.metaKey)
        scaleBy.current(Math.exp(-event.deltaY / 300), x, y);
      else
        setView((now) => ({
          ...now,
          x: now.x - (event.shiftKey ? event.deltaY : event.deltaX),
          y: now.y - (event.shiftKey ? 0 : event.deltaY),
        }));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  return { view, setView, at, scaleTo, showAll };
}
