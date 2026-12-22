// The card of what is running now. Home leaves it out while nothing is.

import { StatusIcon } from "@workstation/ui";
import { useWidgetHost } from "@/features/widgets/widgets.ts";
import { useNow } from "@/lib/use-now.ts";
import { elapsed } from "@/state/run-state.ts";
import { placeOf } from "@/state/workspace.ts";
import { Quiet } from "./card.tsx";

export const ROW =
  "flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

export function WorkingNow() {
  const { workspace, board, onOpen } = useWidgetHost();
  const now = useNow(30_000);
  if (board.working.length === 0) return <Quiet>Nothing now.</Quiet>;
  return (
    <ul className="flex flex-col">
      {board.working.slice(0, 4).map((card) => {
        const project = placeOf(workspace, card.conversation.id).project;
        const since = card.conversation.busySince;
        return (
          <li key={card.conversation.id}>
            <button
              type="button"
              className={ROW}
              onClick={() => onOpen(card.conversation.id)}
            >
              <StatusIcon status="working" />
              <span className="min-w-0 flex-1 truncate">
                {card.conversation.title}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {[
                  project?.name,
                  since === undefined ? undefined : elapsed(now - since),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
