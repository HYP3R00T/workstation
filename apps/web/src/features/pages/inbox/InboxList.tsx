// The list of the inbox, in the side column.

import type { InboxItem, Workspace } from "@workstation/protocol";
import { cn, Hint, Segmented, StatusIcon } from "@workstation/ui";
import {
  BotIcon,
  CheckCheckIcon,
  CircleXIcon,
  ClockIcon,
  CoinsIcon,
  LayoutGridIcon,
  MessageCircleQuestionIcon,
} from "lucide-react";
import { ago } from "@/lib/ago.ts";
import { markInboxRead } from "@/state/workspace/inbox.ts";
import {
  chosenStore,
  type Entry,
  entryStatus,
  tabStore,
  useChosen,
  useEntries,
  WORK_STATUS,
} from "./inbox-entries.ts";

function KindIcon({ item }: { item: InboxItem }) {
  const className = "size-4 shrink-0";
  if (item.kind === "schedule" && item.outcome === undefined)
    return <ClockIcon className={cn(className, "text-muted-foreground")} />;
  if (item.kind === "studio")
    return (
      <LayoutGridIcon className={cn(className, "text-muted-foreground")} />
    );
  if (item.outcome === "questions")
    return (
      <MessageCircleQuestionIcon className={cn(className, "text-warning")} />
    );
  if (item.outcome === "stopped")
    return <CircleXIcon className={cn(className, "text-destructive")} />;
  return <BotIcon className={cn(className, "text-muted-foreground")} />;
}

/** The side column: the tabs and the items, the chosen one marked. */
export function InboxList({
  workspace,
  onChoose,
}: {
  workspace: Workspace | undefined;
  onChoose: () => void;
}) {
  const { entries, now } = useEntries(workspace);
  const tab = tabStore.use();
  const list = entries[tab];
  const chosen = useChosen(list);
  const unread =
    (workspace?.inbox ?? []).some((item) => item.read !== true) ||
    entries.needs.some((entry) => entry.kind === "error");
  const openWork = entries.work.filter((entry) => entry.unread).length;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2 px-2 pt-2 pb-2">
        <div className="flex h-8 items-center gap-2 px-1.5">
          <h2 className="flex-1 text-sm font-semibold">Inbox</h2>
          {!unread ? null : (
            <Hint
              label="Mark all done"
              render={
                <button
                  type="button"
                  aria-label="Mark all done"
                  onClick={() => void markInboxRead()}
                  className="grid size-7 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&_svg]:size-4"
                />
              }
            >
              <CheckCheckIcon />
            </Hint>
          )}
        </div>
        <Segmented
          label="Show"
          className="w-full [&_button]:flex-auto [&_button]:px-1.5 [&_button]:text-xs"
          value={tab}
          options={[
            {
              value: "needs",
              label: `For you${entries.needs.length === 0 ? "" : ` ${entries.needs.length}`}`,
            },
            { value: "today", label: "Today" },
            { value: "all", label: "All" },
            {
              value: "work",
              label: `Work${openWork === 0 ? "" : ` ${openWork}`}`,
            },
          ]}
          onChange={(next) => {
            tabStore.set(next);
            chosenStore.set(undefined);
          }}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {list.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {tab === "needs"
              ? "Nothing needs you."
              : tab === "today"
                ? "Nothing finished today yet."
                : tab === "work"
                  ? "No work handed out yet."
                  : "Nothing arrived yet."}
          </p>
        ) : (
          <ul className="flex flex-col gap-px">
            {list.map((entry) => (
              <li key={entry.key}>
                <button
                  type="button"
                  aria-current={entry === chosen ? "true" : undefined}
                  onClick={() => {
                    chosenStore.set(entry.key);
                    onChoose();
                  }}
                  className="grid w-full grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-2 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=true]:bg-sidebar-accent"
                >
                  <span className="mt-0.5 flex">
                    <EntryIcon entry={entry} />
                  </span>
                  <span
                    className={cn(
                      "truncate text-sm",
                      entry.unread ? "font-medium" : "text-muted-foreground",
                    )}
                  >
                    {entry.title}
                  </span>
                  <span
                    className={cn(
                      "col-start-2 truncate text-xs",
                      entry.kind === "question"
                        ? "text-warning"
                        : entry.kind === "error"
                          ? "text-destructive"
                          : "text-muted-foreground",
                    )}
                  >
                    {entry.from} ·{" "}
                    {entry.work === undefined
                      ? entry.kind
                      : entry.work.state.replaceAll("_", " ")}{" "}
                    · {ago(entry.at, now)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function EntryIcon({ entry }: { entry: Entry }) {
  if (entry.proposal !== undefined)
    return (
      <StatusIcon status={entry.proposal.auto === true ? "done" : "waiting"} />
    );
  if (entry.spending !== undefined)
    return <CoinsIcon className="size-4 shrink-0 text-warning" />;
  if (entry.item !== undefined) return <KindIcon item={entry.item} />;
  if (entry.work !== undefined)
    return <StatusIcon status={WORK_STATUS[entry.work.state]} />;
  return <StatusIcon status={entryStatus(entry)} />;
}
