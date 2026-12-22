// The card of what is running now.

import type { Workspace } from "@workstation/protocol";
import { StatusIcon } from "@workstation/ui";
import { LoaderIcon } from "lucide-react";
import { elapsed } from "@/features/conversations/run-state.ts";
import { placeOf } from "@/features/conversations/workspace.ts";
import type { Board } from "@/features/projects/board.ts";
import { Card, Quiet } from "./card.tsx";

export const ROW =
  "flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

export function WorkingNow({
  workspace,
  board,
  now,
  onOpen,
}: {
  workspace: Workspace;
  board: Board;
  now: number;
  onOpen: (id: number) => void;
}) {
  return (
    <Card icon={<LoaderIcon />} title="Working now">
      {board.working.length === 0 ? (
        <Quiet>Nothing is running. Started work shows here.</Quiet>
      ) : (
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
      )}
    </Card>
  );
}
