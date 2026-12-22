// Goes to a message found by a search: loads older messages until it is there, brings the matched words into view and
// marks them until the next jump.
import { type RefObject, useEffect } from "react";
import { jump } from "@/state/search.ts";
import type { useConversation } from "./use-conversation.ts";

const MARK = "found";

/** Where the words are in an element's text, first to last. */
function rangesOf(element: Element, words: readonly string[]): Range[] {
  const wanted = new Set(words.map((word) => word.toLowerCase()));
  const found: Range[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode())
    for (const match of (node.textContent ?? "").matchAll(/[\p{L}\p{N}_]+/gu))
      if (wanted.has(match[0].toLowerCase())) {
        const range = new Range();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        found.push(range);
      }
  return found;
}

export function useJump(
  {
    conversationId,
    items,
    before,
    loadingOlder,
    loadOlder,
  }: Pick<
    ReturnType<typeof useConversation>,
    "conversationId" | "items" | "before" | "loadingOlder" | "loadOlder"
  >,
  scroller: RefObject<HTMLDivElement | null>,
  /** Stops following the newest message. */
  unpin: () => void,
): void {
  const asked = jump.use();
  useEffect(() => {
    const view = scroller.current;
    const oldest = items[0]?.id;
    if (
      asked === undefined ||
      asked.conversationId !== conversationId ||
      view === null ||
      oldest === undefined
    )
      return;
    unpin();
    if (oldest > asked.entry && before !== undefined) {
      if (!loadingOlder) void loadOlder(100);
      return;
    }
    // After the messages just loaded are laid out, and the view has settled where they were added.
    const frame = requestAnimationFrame(() => {
      jump.set(undefined);
      const holder = [...view.querySelectorAll("[data-entry]")].find(
        (element) => Number(element.getAttribute("data-entry")) >= asked.entry,
      );
      const message = holder?.firstElementChild;
      if (holder === undefined || message == null) return;
      const ranges = rangesOf(holder, asked.words);
      const at = (ranges[0] ?? message).getBoundingClientRect();
      view.scrollTop +=
        at.top - view.getBoundingClientRect().top - view.clientHeight / 3;
      if ("highlights" in CSS)
        CSS.highlights.set(MARK, new Highlight(...ranges));
    });
    return () => cancelAnimationFrame(frame);
  }, [
    asked,
    conversationId,
    items,
    before,
    loadingOlder,
    loadOlder,
    scroller,
    unpin,
  ]);
}
