// The pop-ups of the counts in the status bar: the threads that run, each with Stop, and what needs you.
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { ErrorLine, IconButton, StatusIcon } from "@workstation/ui";
import { SquareIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  chooseEntry,
  type Entry,
  entryStatus,
} from "@/features/pages/inbox/inbox-entries.ts";
import { call } from "@/lib/api.ts";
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
  running,
  workspace,
  onOpen,
}: {
  running: readonly ConversationInfo[];
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const now = useNow(1000);
  const [problem, setProblem] = useState<string>();
  const [stopping, setStopping] = useState<ReadonlySet<number>>(new Set());
  const stop = async (id: number) => {
    setStopping((current) => new Set(current).add(id));
    const item = running.find((one) => one.id === id);
    // One that is free itself has only what it handed out to stop.
    const failed =
      item?.busy === false
        ? (
            await Promise.all(
              (item.helpers ?? []).map((helper) =>
                call(
                  "POST",
                  `/api/conversations/${id}/helpers/${helper.id}/stop`,
                ),
              ),
            )
          ).find((problem) => problem !== undefined)
        : await call("POST", `/api/conversations/${id}/stop`);
    setProblem(failed);
    if (failed !== undefined)
      setStopping((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
  };
  return (
    <>
      <ul className="-mx-1.5 -my-1 flex flex-col">
        {running.slice(0, MOST).map((item) => (
          <Row
            key={item.id}
            icon={<StatusIcon status="working" dot />}
            title={item.title}
            line={[
              placeOf(workspace, item.id).project?.name,
              stopping.has(item.id)
                ? "stopping"
                : item.busySince === undefined
                  ? item.helpers
                      ?.map(
                        ({ title, since }) =>
                          `${title} ${elapsed(now - since)}`,
                      )
                      .join(", ")
                  : elapsed(now - item.busySince),
            ]
              .filter(Boolean)
              .join(" · ")}
            onClick={() => onOpen(item.id)}
          >
            <IconButton
              label={`Stop ${item.title}`}
              disabled={stopping.has(item.id)}
              onClick={() => void stop(item.id)}
            >
              <SquareIcon />
            </IconButton>
          </Row>
        ))}
        <More count={running.length - MOST} />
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
