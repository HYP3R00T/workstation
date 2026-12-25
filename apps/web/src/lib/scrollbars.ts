// A scroll bar shows only while the pointer is on its line (styles/index.css). CSS alone cannot say that: a thumb knows
// when the pointer is on itself, not on the line around it. So whatever scrolls under the pointer is marked here.

const MARK = "data-scrollbar";

type Box = Pick<
  HTMLElement,
  "clientLeft" | "clientTop" | "clientWidth" | "clientHeight"
> & { left: number; top: number; right: number; bottom: number };

/** Whether a point inside a box is past its content, on one of its scroll bars, and not on its border. */
export function onScrollbar(box: Box, x: number, y: number): boolean {
  const right = box.left + box.clientLeft + box.clientWidth;
  const bottom = box.top + box.clientTop + box.clientHeight;
  return (
    x >= box.left + box.clientLeft &&
    y >= box.top + box.clientTop &&
    x < box.right &&
    y < box.bottom &&
    (x >= right || y >= bottom)
  );
}

function boxOf(element: Element): Box {
  const { clientLeft, clientTop, clientWidth, clientHeight } = element;
  const client = { clientLeft, clientTop, clientWidth, clientHeight };
  // The page itself is as large as all it holds; its scroll bars are at the edge of the window.
  if (element === document.documentElement)
    return {
      ...client,
      left: 0,
      top: 0,
      right: innerWidth,
      bottom: innerHeight,
    };
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return {
    ...client,
    left,
    top,
    right: right - Number.parseFloat(style.borderRightWidth),
    bottom: bottom - Number.parseFloat(style.borderBottomWidth),
  };
}

let marked: Element | undefined;

function mark(next: Element | undefined): void {
  if (next === marked) return;
  marked?.removeAttribute(MARK);
  next?.setAttribute(MARK, "");
  marked = next;
}

function follow(event: PointerEvent): void {
  // While a thumb is dragged the pointer may leave the line.
  if (event.buttons !== 0) return;
  const at = event.target;
  mark(
    at instanceof Element &&
      (at.scrollHeight > at.clientHeight || at.scrollWidth > at.clientWidth) &&
      onScrollbar(boxOf(at), event.clientX, event.clientY)
      ? at
      : undefined,
  );
}

if (typeof document !== "undefined") {
  const quiet = { capture: true, passive: true };
  document.addEventListener("pointermove", follow, quiet);
  document.addEventListener("pointerover", follow, quiet);
  document.documentElement.addEventListener("pointerleave", (event) => {
    if (event.buttons === 0) mark(undefined);
  });
}
