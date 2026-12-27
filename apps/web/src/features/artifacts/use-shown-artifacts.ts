// Opens the panel on what the agent of a conversation has just shown: the first time, and when it shows one again
// unchanged, which is to bring it up. A new version alone opens nothing the person has closed.
import { useEffect, useRef } from "react";
import { useShell } from "@/state/shell.ts";
import { useToolbox } from "@/state/toolbox.ts";
import { pickArtifact, shownNow } from "./artifacts.ts";

export function useShownArtifacts(conversationId: number | undefined): void {
  const shown = shownNow.use();
  const { narrow } = useShell();
  const toolbox = useToolbox();
  const latest = useRef(toolbox);
  latest.current = toolbox;
  useEffect(() => {
    if (shown === undefined || shown.conversationId !== conversationId) return;
    // After the toolbox has begun anew for the conversation just opened.
    const timer = setTimeout(() => {
      shownNow.set(undefined);
      const { open, view, setView, toggle } = latest.current;
      const watching = open && view === "artifact";
      // On a narrow window it would cover the chat: its card is there to press.
      if ((narrow && !shown.asked) || (!shown.open && !watching)) return;
      pickArtifact(shown.conversationId, { id: shown.id });
      setView("artifact");
      toggle(true);
    });
    return () => clearTimeout(timer);
  }, [shown, conversationId, narrow]);
}
