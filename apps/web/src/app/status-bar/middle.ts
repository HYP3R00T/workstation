// Where the middle of the status bar goes: in the middle of the window, whatever stands on its two sides.
import { type RefObject, useLayoutEffect, useState } from "react";

/** Between the middle and a side. */
const GAP = 12;
/** With less than this, being in the middle is given up for the room there is. */
const LEAST = 120;

export type Room = { left: number; width: number };

/** The room in the middle of a bar, as wide as it can be without touching a side. */
export function middleOf(bar: number, left: number, right: number): Room {
  const side = Math.max(left, right) + GAP;
  const centred = bar - 2 * side;
  if (centred >= LEAST) return { left: side, width: centred };
  return {
    left: left + GAP,
    width: Math.max(0, bar - left - right - 2 * GAP),
  };
}

/**
 * The same, measured, and again whenever the window or a side changes. Both sides stand in the bar itself,
 * and are drawn by who calls this: a part of the bar would look before the side after it is there.
 */
export function useMiddle(
  left: RefObject<HTMLElement | null>,
  right: RefObject<HTMLElement | null>,
): Room {
  const [room, setRoom] = useState<Room>({ left: 0, width: 0 });
  useLayoutEffect(() => {
    const [one, other] = [left.current, right.current];
    const bar = one?.parentElement;
    if (one == null || other == null || bar == null) return;
    const measure = () => {
      const { left: from, right: to } = bar.getBoundingClientRect();
      const next = middleOf(
        to - from,
        one.getBoundingClientRect().right - from,
        to - other.getBoundingClientRect().left,
      );
      setRoom((now) =>
        now.left === next.left && now.width === next.width ? now : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [bar, one, other]) observer.observe(element);
    return () => observer.disconnect();
  }, [left, right]);
  return room;
}
