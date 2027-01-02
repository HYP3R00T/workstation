// Where the transcript is scrolled: it stays at the newest message while the owner is there, keeps the view still when
// older messages are added above it, and loads those as its top comes into view.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { useConversation } from "@/features/conversation/chat/use-conversation.ts";
import { FOLD_TOGGLED } from "./FoldedText.tsx";

type Shown = Pick<
  ReturnType<typeof useConversation>,
  "items" | "text" | "live" | "outbox" | "before" | "loadOlder"
> & {
  /** The model chosen: another one draws a line at the end. */
  model: string | undefined;
};

export function useTranscriptScroll({
  items,
  text,
  live,
  outbox,
  before,
  loadOlder,
  model,
}: Shown) {
  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const heightBeforeOlder = useRef<number | undefined>(undefined);
  const oldestId = items[0]?.id;

  /** Goes to the newest message. */
  const toEnd = () => {
    const element = scroller.current;
    if (!element) return;
    element.scrollTo({
      top: element.scrollHeight,
      behavior: "smooth",
    });
  };

  // Stay at the bottom while the user is there; keep the view still when older messages are added above it.
  const onScroll = useCallback(() => {
    const element = scroller.current;
    if (!element) return;
    pinned.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 80;
    setAwayFromEnd(!pinned.current);
  }, []);
  // Opening a long message leaves the newest one further down: what comes in must not take the owner there.
  useEffect(() => {
    const element = scroller.current;
    element?.addEventListener(FOLD_TOGGLED, onScroll);
    return () => element?.removeEventListener(FOLD_TOGGLED, onScroll);
  }, [onScroll]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs whenever the content changes size.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (heightBeforeOlder.current !== undefined) {
      element.scrollTop += element.scrollHeight - heightBeforeOlder.current;
      heightBeforeOlder.current = undefined;
    } else if (pinned.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [items, text, live, outbox, model]);

  // What opens beside it makes it narrower, and so longer: the newest message stays in view.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Load the next older page when the top of the list scrolls into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: observe again once the oldest item changes.
  useEffect(() => {
    const target = top.current;
    if (!target || before === undefined) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        heightBeforeOlder.current = scroller.current?.scrollHeight;
        void loadOlder();
      },
      { root: scroller.current },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [before, oldestId, loadOlder]);

  return {
    scroller,
    top,
    awayFromEnd,
    onScroll,
    toEnd,
    /** Follows the newest message from now on, as after sending one. */
    pin: () => {
      pinned.current = true;
    },
    unpin: useCallback(() => {
      pinned.current = false;
    }, []),
  };
}
