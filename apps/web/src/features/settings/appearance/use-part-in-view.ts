// Which part of a long page is in view, for the preview beside it.

import { useCallback, useEffect, useRef, useState } from "react";
import { type PreviewPart, tryInPreview } from "./AppearancePreview.tsx";

/** Which section is in the middle band of the window, for the preview to follow; `track` marks each one. */
export function usePartInView() {
  const [part, setPart] = useState<PreviewPart>("theme");
  const parts = useRef(new Map<PreviewPart, HTMLElement>());
  useEffect(() => {
    const first = parts.current.values().next().value;
    const scroller = first === undefined ? null : scrollerOf(first);
    if (scroller === null) return;
    // The last section whose top has passed the upper third of the page is the one being read; at the very bottom,
    // the last section, however short.
    const pick = () => {
      const view = scroller.getBoundingClientRect();
      const line = view.top + view.height / 3;
      const atEnd =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      let found: PreviewPart = "theme";
      let highest = Number.NEGATIVE_INFINITY;
      for (const [id, element] of parts.current) {
        const top = element.getBoundingClientRect().top;
        if ((atEnd || top <= line) && top > highest) {
          highest = top;
          found = id;
        }
      }
      setPart(found);
    };
    pick();
    scroller.addEventListener("scroll", pick, { passive: true });
    return () => scroller.removeEventListener("scroll", pick);
  }, []);
  // Leaving the page while resting on a card leaves nothing tried.
  useEffect(() => () => tryInPreview({}), []);
  const track = useCallback(
    (id: PreviewPart) => (element: HTMLDivElement | null) => {
      if (element !== null) parts.current.set(id, element);
    },
    [],
  );
  return { part, track };
}

/** The nearest element around this one that scrolls. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    const overflow = getComputedStyle(at).overflowY;
    if (overflow === "auto" || overflow === "scroll") return at;
  }
  return null;
}
