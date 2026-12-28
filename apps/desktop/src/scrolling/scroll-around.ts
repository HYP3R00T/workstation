// The part of middle-click.ts that runs beside the page. A frame that was clicked with the middle mouse button and has
// nothing to scroll says so, and the page around it scrolls as Chromium would: the further from the click, the faster.

/** How far the mouse moves before anything scrolls, in pixels. */
const STILL = 15;

/** Pixels a second at that distance, as measured of Chromium's own (Electron 45). */
export function speedAt(distance: number): number {
  const far = Math.abs(distance);
  return far < STILL ? 0 : Math.sign(distance) * 0.041 * far ** 2.2;
}

/** What scrolls around an element, if anything does. */
function scrollerOf(element: Element): Element | undefined {
  for (let one = element.parentElement; one !== null; one = one.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(one);
    const down = one.scrollHeight > one.clientHeight;
    const across = one.scrollWidth > one.clientWidth;
    if (down && /auto|scroll/.test(overflowY)) return one;
    if (across && /auto|scroll/.test(overflowX)) return one;
  }
  return undefined;
}

type Point = { screenX: number; screenY: number };

/** Scrolls until the next click, key or turn of the wheel. Gives what follows the mouse, and what lets go of it. */
function scrollFrom(scroller: Element, from: Point) {
  let at = from;
  let before = performance.now();
  const left = { x: 0, y: 0 };
  // Over everything, so that the last click does nothing else. Chromium gives a frame the mouse all the same, unless the
  // frame lets it through.
  const cover = document.createElement("div");
  cover.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;cursor:all-scroll";
  document.body.append(cover);
  const frames = [...document.querySelectorAll("iframe")].map((frame) => {
    const { pointerEvents } = frame.style;
    frame.style.pointerEvents = "none";
    return { frame, pointerEvents };
  });
  const over = new AbortController();
  const { signal } = over;
  const end = () => {
    over.abort();
    cover.remove();
    for (const { frame, pointerEvents } of frames)
      frame.style.pointerEvents = pointerEvents;
  };
  const move = (to: Point) => {
    at = to;
  };
  cover.addEventListener("mousemove", move);
  cover.addEventListener("mousedown", (event) => {
    event.preventDefault();
    over.abort();
  });
  for (const last of ["click", "auxclick", "contextmenu"])
    cover.addEventListener(last, end);
  addEventListener("keydown", end, { capture: true, signal });
  addEventListener("wheel", end, { capture: true, signal });
  addEventListener("blur", () => !document.hasFocus() && end(), { signal });
  const step = (now: number) => {
    if (signal.aborted) return;
    const seconds = Math.min(now - before, 100) / 1000;
    before = now;
    left.x += speedAt(at.screenX - from.screenX) * seconds;
    left.y += speedAt(at.screenY - from.screenY) * seconds;
    const [x, y] = [Math.trunc(left.x), Math.trunc(left.y)];
    left.x -= x;
    left.y -= y;
    scroller.scrollBy({ left: x, top: y, behavior: "instant" });
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return {
    move,
    /** Held down while it moved: letting go ends it. Else it was a click, and the next one does. */
    up: (to: Point) => {
      const far = Math.max(
        Math.abs(to.screenX - from.screenX),
        Math.abs(to.screenY - from.screenY),
      );
      if (far >= STILL) end();
    },
  };
}

export function scrollAroundFrames(): void {
  let held: ReturnType<typeof scrollFrom> | undefined;
  addEventListener("message", ({ data, source }) => {
    const said: unknown = data?.workstationMiddleButton;
    if (!Array.isArray(said) || source === null) return;
    const [what, screenX, screenY] = said;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
    const to = { screenX, screenY };
    if (what === "mousemove") held?.move(to);
    if (what === "mouseup") {
      held?.up(to);
      held = undefined;
    }
    if (what !== "mousedown") return;
    const frame = [...document.querySelectorAll("iframe")].find(
      (one) => one.contentWindow === source,
    );
    // What a frame says is its own word. A real press gave it the focus.
    if (frame === undefined || document.activeElement !== frame) return;
    if (!navigator.userActivation.isActive) return;
    const scroller = scrollerOf(frame);
    if (scroller !== undefined) held = scrollFrom(scroller, to);
  });
}
