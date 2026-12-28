// The card under a turn that changed files, whichever tool changed them.
import type { Item } from "@workstation/protocol";
import { ChangeCard } from "@/features/conversation/chat/transcript/transcript-parts.tsx";
import { askedChanges } from "@/state/conversations/changes.ts";
import {
  type ChangedCall,
  during,
  outputsOf,
  spanOf,
  withSeen,
} from "@/state/conversations/outputs.ts";
import { useTools } from "@/state/window/side-tools.ts";
import { closeFile } from "@/state/window/viewed-file.ts";

export function TurnChangeCard({
  conversationId,
  items,
  next,
  calls,
}: {
  conversationId: number | undefined;
  items: readonly Item[];
  next: { items: readonly Item[] } | undefined;
  calls: readonly ChangedCall[];
}) {
  const tools = useTools();
  const span = spanOf(items, next?.items);
  const seen = span === undefined ? [] : during(calls, span);
  return (
    <ChangeCard
      files={withSeen(outputsOf(items), seen)}
      onReview={() => {
        if (
          conversationId !== undefined &&
          span !== undefined &&
          seen.length > 0
        )
          askedChanges.set({ conversationId, ...span });
        else {
          // Changed before Core kept copies, or with that switched off: only the list is left.
          closeFile();
          tools.open("files");
        }
      }}
    />
  );
}
