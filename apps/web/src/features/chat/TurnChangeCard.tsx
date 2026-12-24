// The card under a turn that changed files, whichever tool changed them.
import type { Item } from "@workstation/protocol";
import { askedChanges } from "@/state/changes.ts";
import {
  type ChangedCall,
  during,
  outputsOf,
  spanOf,
  withSeen,
} from "@/state/outputs.ts";
import { useOpenToolbox } from "@/state/toolbox.ts";
import { closeFile } from "@/state/viewed-file.ts";
import { ChangeCard } from "./transcript-parts.tsx";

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
  const openToolbox = useOpenToolbox();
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
          openToolbox("files");
        }
      }}
    />
  );
}
