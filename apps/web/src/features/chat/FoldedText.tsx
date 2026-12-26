// A text of the owner's that shows only its first lines when it is long, with Show more under it: after sending, it is
// the answer they want to read.

import { Button } from "@workstation/ui";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";

/** Sent up the page after the owner opened or folded a text: what is below it has moved. */
export const FOLD_TOGGLED = "foldtoggled";

/** How many lines a folded text shows: the 8 in `max-h-[8lh]` below. */
const LINES = 8;

/** Folding must hide more than a line or two, or the button takes the room that it saves. */
export const isLong = (height: number, lineHeight: number) =>
  height > (LINES + 2.5) * lineHeight;

export function FoldedText({
  children,
  onOpen,
}: {
  children: ReactNode;
  /** Runs as it opens, such as to load the rest. */
  onOpen?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const id = useId();

  // Whether it is long is an attribute and no state, so that it is there before the chat sets where it is scrolled, and
  // before a resized pane is painted.
  useLayoutEffect(() => {
    const content = text.current;
    if (content === null) return;
    const measure = () =>
      root.current?.toggleAttribute(
        "data-long",
        isLong(
          content.offsetHeight,
          Number.parseFloat(getComputedStyle(content).lineHeight),
        ),
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  const show = (next: boolean) => {
    if (next) onOpen?.();
    flushSync(() => setOpen(next));
    // Folded from its end, its beginning may be far above.
    if (!next) root.current?.scrollIntoView({ block: "nearest" });
    root.current?.dispatchEvent(new Event(FOLD_TOGGLED, { bubbles: true }));
  };

  // Nothing hidden is gone to: a search opens it first (lib/mark-words.ts), and so does the keyboard on a link in it.
  useEffect(() => {
    const element = root.current;
    const reveal = () => flushSync(() => setOpen(true));
    const reached = ({ target }: FocusEvent) => {
      const end = text.current?.parentElement?.getBoundingClientRect().bottom;
      if (
        target instanceof Element &&
        text.current?.contains(target) &&
        target.getBoundingClientRect().bottom > (end ?? 0)
      )
        reveal();
    };
    element?.addEventListener("beforematch", reveal);
    element?.addEventListener("focusin", reached);
    return () => {
      element?.removeEventListener("beforematch", reveal);
      element?.removeEventListener("focusin", reached);
    };
  }, []);

  return (
    <div ref={root} className="group/fold scroll-mt-6">
      <div
        id={id}
        className={
          open
            ? undefined
            : "overflow-clip group-data-long/fold:max-h-[8lh] group-data-long/fold:mask-b-from-60%"
        }
      >
        <div ref={text}>{children}</div>
      </div>
      <Button
        variant="link"
        size="xs"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => show(!open)}
        className="mt-1 hidden px-0 text-foreground/80 group-data-long/fold:flex hover:text-foreground"
      >
        {open ? "Show less" : "Show more"}
      </Button>
    </div>
  );
}
