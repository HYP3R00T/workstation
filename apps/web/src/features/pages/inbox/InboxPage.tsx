// The Inbox: a list in the side column (Needs you, Done today, All) and the chosen item in the main area, answered in
// place. A question shows its options there and the answer goes straight to the thread, which keeps running; a
// failure or a report says what happened and opens its thread. The Work tab is the work ledger: what was handed out
// and where it stands. Its keys are listed in
// the shortcut sheet (palette/page-keys.ts).

import type { Workspace } from "@workstation/protocol";
import {
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  PageHeader,
} from "@workstation/ui";
import { CheckIcon, ExternalLinkIcon, InboxIcon } from "lucide-react";
import { useEffect } from "react";
import { chosenSchedule } from "@/features/conversation/schedules/chosen-schedule.ts";
import { ago } from "@/lib/ago.ts";
import { useShell } from "@/state/window/shell.ts";
import { markInboxRead, updateWork } from "@/state/workspace/inbox.ts";
import { ProposalCard, Question, SpendingCard } from "./entry-cards.tsx";
import { EntryIcon } from "./InboxList.tsx";
import {
  chosenStore,
  type Entry,
  tabStore,
  useChosen,
  useEntries,
} from "./inbox-entries.ts";
import { OfferCard } from "./OfferCard.tsx";

/** The main area: the chosen item, answered in place. */
export function InboxPage({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (conversationId: number) => void;
}) {
  const { entries, now } = useEntries(workspace);
  const shell = useShell();
  const tab = tabStore.use();
  const list = entries[tab];
  const chosen = useChosen(list);
  const index = chosen === undefined ? -1 : list.indexOf(chosen);
  const openEntry = (entry: Entry) => {
    const scheduleId = entry.item?.scheduleId;
    if (scheduleId === undefined) return onOpen(entry.conversationId);
    chosenSchedule.set(scheduleId);
    shell.selectActivity("schedules");
  };
  const openLabel =
    chosen?.item?.scheduleId === undefined ? "Open thread" : "Open schedule";
  const done = (entry: Entry) => {
    if (entry.item !== undefined) void markInboxRead({ ids: [entry.item.id] });
    else if (entry.kind === "error")
      void markInboxRead({ failures: [entry.conversationId] });
    if (entry.work !== undefined && entry.unread)
      void updateWork(entry.work.id, { state: "done" });
    const next = list[index + 1] ?? list[index - 1];
    chosenStore.set(next?.key);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, [contenteditable=true]") ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key === "j" || event.key === "k") {
        const next = list[index + (event.key === "j" ? 1 : -1)];
        if (next !== undefined) chosenStore.set(next.key);
      } else if (event.key === "Enter" && chosen !== undefined)
        openEntry(chosen);
      else if (event.key === "e" && chosen !== undefined) done(chosen);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  if (chosen === undefined)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <PageHeader trail={["Inbox"]} />
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>
              {tab === "needs" ? "Nothing needs you" : "Nothing here"}
            </EmptyTitle>
            <EmptyDescription>
              Questions, failures and reports land here, so you answer them in
              one place without opening each thread.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        trail={[chosen.from, chosen.title]}
        actions={
          <Button variant="ghost" size="sm" onClick={() => openEntry(chosen)}>
            <ExternalLinkIcon />
            {openLabel}
          </Button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
          {chosen.spending !== undefined ? (
            <SpendingCard
              key={chosen.key}
              wait={chosen.spending}
              workspace={workspace}
              onOpen={onOpen}
            />
          ) : chosen.proposal?.offer !== undefined ? (
            <OfferCard
              key={chosen.key}
              proposal={chosen.proposal}
              sectionId={
                workspace?.conversations.find(
                  (item) => item.id === chosen.conversationId,
                )?.sectionId
              }
              onDone={() => done(chosen)}
              onOpen={onOpen}
            />
          ) : chosen.proposal !== undefined ? (
            <ProposalCard
              key={chosen.key}
              proposal={chosen.proposal}
              now={now}
              onDone={() => done(chosen)}
            />
          ) : chosen.kind === "question" ? (
            <Question
              key={chosen.key}
              entry={chosen}
              now={now}
              onDone={() => done(chosen)}
            />
          ) : (
            <div className="flex flex-col gap-2 rounded-xl bg-card p-4">
              <div className="flex items-center gap-2 text-sm">
                <EntryIcon entry={chosen} />
                <span className="font-medium">{chosen.title}</span>
                <span className="ml-auto text-xs text-muted-foreground">
                  {ago(chosen.at, now)}
                </span>
              </div>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                {chosen.line}
              </p>
              <div className="flex gap-2 pt-1">
                <Button size="sm" onClick={() => openEntry(chosen)}>
                  {openLabel}
                </Button>
                {!chosen.unread ? null : (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => done(chosen)}
                  >
                    <CheckIcon />
                    Done
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
