// Goes to a message found by a search: loads older messages until it is there, brings the matched words into view and
// marks them until the next jump.
import { type RefObject, useEffect } from "react";
import type { useConversation } from "@/features/conversation/chat/use-conversation.ts";
import { goToWords } from "@/lib/mark-words.ts";
import { jump } from "@/state/conversations/search.ts";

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
      goToWords(view, asked.words.length === 0 ? message : holder, asked.words);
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
