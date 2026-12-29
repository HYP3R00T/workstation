// Opens the panel on what the agent of a conversation has just shown: the first time, and when it shows one again
// unchanged, which is to bring it up. A new version alone opens nothing the person has closed.
import { useEffect, useRef } from "react";
import { useShell } from "@/state/window/shell.ts";
import { useTools } from "@/state/window/side-tools.ts";
import { pickArtifact, shownNow } from "./artifacts.ts";

export function useShownArtifacts(conversationId: number | undefined): void {
  const shown = shownNow.use();
  const { narrow } = useShell();
  const tools = useTools(conversationId);
  const latest = useRef(tools);
  latest.current = tools;
  useEffect(() => {
    if (shown === undefined || shown.conversationId !== conversationId) return;
    const timer = setTimeout(() => {
      shownNow.set(undefined);
      const { view, open } = latest.current;
      const watching = view === "artifact";
      // On a narrow window it would cover the chat: its card is there to press.
      if ((narrow && !shown.asked) || (!shown.open && !watching)) return;
      pickArtifact(shown.conversationId, { id: shown.id });
      open("artifact");
    });
    return () => clearTimeout(timer);
  }, [shown, conversationId, narrow]);
}
