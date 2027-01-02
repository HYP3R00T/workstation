// The pop-ups of the counts in the status bar: the work that runs, each with Stop, and what needs you.
import type { Workspace } from "@workstation/protocol";
import { ErrorLine, IconButton, StatusIcon } from "@workstation/ui";
import { SquareIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { type AtWork, useLive } from "@/features/pages/activity/at-work.ts";
import { type LiveRow, stopRow } from "@/features/pages/activity/live-rows.ts";
import {
  chooseEntry,
  type Entry,
  entryStatus,
} from "@/features/pages/inbox/inbox-entries.ts";
import { useNow } from "@/lib/use-now.ts";
import { elapsed } from "@/state/conversations/run-state.ts";
import { placeOf } from "@/state/workspace/workspace.ts";

/** Past this many, the screen behind the readout has the rest. */
const MOST = 6;

function Row({
  icon,
  title,
  line,
  onClick,
  children,
}: {
  icon: ReactNode;
  title: string;
  line: string;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <li className="flex items-center gap-1">
      <button
        type="button"
        onClick={onClick}
        className="grid min-w-0 flex-1 grid-cols-[1rem_minmax(0,1fr)] gap-x-2 rounded-md px-1.5 py-1 text-left outline-none hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex h-4 items-center">{icon}</span>
        <span className="truncate">{title}</span>
        <span className="col-start-2 line-clamp-2 text-muted-foreground tabular-nums">
          {line}
        </span>
      </button>
      {children}
    </li>
  );
}

const More = ({ count }: { count: number }) =>
  count <= 0 ? null : (
    <li className="px-1.5 py-1 pl-7.5 text-muted-foreground">{count} more</li>
  );

export function RunningPopup({
  running: { rows, jobs },
  workspace,
  onOpen,
}: {
  running: AtWork;
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const now = useNow(1000);
  const live = useLive(workspace, rows.length > 0);
  const [problem, setProblem] = useState<string>();
  const [stopping, setStopping] = useState<ReadonlySet<number>>(new Set());
  const stop = async (row: LiveRow) => {
    const id = row.conversationId;
    setStopping((current) => new Set(current).add(id));
    const failed = await stopRow(row);
    setProblem(failed);
    if (failed !== undefined)
      setStopping((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
  };
  const titleOf = (id: number) =>
    workspace?.conversations.find((item) => item.id === id)?.title ??
    "A helper";
  return (
    <>
      <ul className="-mx-1.5 -my-1 flex flex-col">
        {rows.slice(0, MOST).map((row) => {
          const id = row.conversationId;
          const since = live?.[id]?.since;
          return (
            <Row
              key={id}
              icon={<StatusIcon status="working" dot />}
              title={titleOf(id)}
              line={[
                placeOf(workspace, id).project?.name,
                stopping.has(id) ? "stopping" : undefined,
                row.helpers.length === 0
                  ? undefined
                  : `${row.helpers.length} helper${row.helpers.length === 1 ? "" : "s"}`,
                since === undefined ? undefined : elapsed(now - since),
              ]
                .filter(Boolean)
                .join(" · ")}
              onClick={() => onOpen(id)}
            >
              <IconButton
                label={`Stop ${titleOf(id)}`}
                disabled={stopping.has(id)}
                onClick={() => void stop(row)}
              >
                <SquareIcon />
              </IconButton>
            </Row>
          );
        })}
        <More count={rows.length + jobs - Math.min(rows.length, MOST)} />
      </ul>
      <ErrorLine className="mt-2">{problem}</ErrorLine>
    </>
  );
}

/** The questions and failures themselves; each opens in the Inbox, where it is answered. */
export function NeedsYouPopup({
  entries,
  onInbox,
}: {
  entries: readonly Entry[];
  onInbox: () => void;
}) {
  return (
    <ul className="-mx-1.5 -my-1 flex flex-col">
      {entries.slice(0, MOST).map((entry) => (
        <Row
          key={entry.key}
          icon={<StatusIcon status={entryStatus(entry)} dot />}
          title={entry.title}
          line={entry.line}
          onClick={() => {
            chooseEntry(entry.key);
            onInbox();
          }}
        />
      ))}
      <More count={entries.length - MOST} />
    </ul>
  );
}
