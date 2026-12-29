// A project's overview: its status note, what needs the owner, the latest results, the repository, what comes up, the open
// pull requests and issues, and the widgets put there.

import type { Workspace } from "@workstation/protocol";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workstation/ui";
import { CircleCheckIcon } from "lucide-react";
import { useContext, useMemo } from "react";
import { WidgetPlaceContext } from "@/features/apps/widgets/place.ts";
import { WidgetGrid } from "@/features/apps/widgets/WidgetGrid.tsx";
import { ago } from "@/lib/ago.ts";
import { prefillComposer } from "@/state/drafts/prefill.ts";
import type { Board } from "@/state/workspace/board.ts";
import { Block } from "./Block.tsx";
import { LatestResults } from "./LatestResults.tsx";
import { BoardCard, usePreviews } from "./ProjectBoard.tsx";
import { ProjectGitHub } from "./ProjectGitHub.tsx";
import { ComingUp, Repositories } from "./Repositories.tsx";

export function Overview({
  workspace,
  projectId,
  board,
  now,
  onOpen,
  onNew,
}: {
  workspace: Workspace;
  projectId: string;
  board: Board;
  now: number;
  onOpen: (id: number) => void;
  onNew: (() => void) | undefined;
}) {
  const app = useContext(WidgetPlaceContext);
  const place = useMemo(() => ({ ...app, projectId }), [app, projectId]);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <StatusNote
        status={
          workspace.projects.find((item) => item.id === projectId)?.status
        }
        now={now}
      />
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <NeedsYou board={board} now={now} onOpen={onOpen} />
        <LatestResults board={board} now={now} onOpen={onOpen} onNew={onNew} />
        <Repositories projectId={projectId} now={now} />
        <ComingUp workspace={workspace} projectId={projectId} now={now} />
      </div>
      <Block title="Pull requests and issues">
        <ProjectGitHub
          projectId={projectId}
          onAsk={
            onNew === undefined
              ? undefined
              : (text) => {
                  prefillComposer(text);
                  onNew();
                }
          }
        />
      </Block>
      <WidgetPlaceContext.Provider value={place}>
        <WidgetGrid surface={`project:${projectId}`} />
      </WidgetPlaceContext.Provider>
    </div>
  );
}

/** The coordinator's note of where the project stands, rewritten as work finishes. */
function StatusNote({
  status,
  now,
}: {
  status: { text: string; at: number } | undefined;
  now: number;
}) {
  return (
    <Block
      title="Status"
      aside={
        status === undefined ? undefined : (
          <span className="shrink-0 text-xs text-muted-foreground">
            {ago(status.at, now)}
          </span>
        )
      }
    >
      {status === undefined ? (
        <p className="text-sm text-muted-foreground">
          Nothing yet. The Lead writes it as its workers finish.
        </p>
      ) : (
        <p className="text-sm whitespace-pre-wrap break-words">{status.text}</p>
      )}
    </Block>
  );
}

/** What waits on you: questions to answer and failures to retry. */
function NeedsYou({
  board,
  now,
  onOpen,
}: {
  board: Board;
  now: number;
  onOpen: (id: number) => void;
}) {
  const cards = [...board.waiting, ...board.failed];
  const previews = usePreviews(board.waiting);
  return (
    <Block title="Needs you">
      {cards.length === 0 ? (
        <Empty className="flex-none px-4 py-6">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-8 [&_svg]:size-4">
              <CircleCheckIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing needs you</EmptyTitle>
            <EmptyDescription>
              No questions are waiting and nothing failed.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {cards.map((card) => (
            <li key={card.conversation.id}>
              <BoardCard
                card={card}
                now={now}
                preview={previews.get(card.conversation.id)}
                onOpen={() => onOpen(card.conversation.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}
