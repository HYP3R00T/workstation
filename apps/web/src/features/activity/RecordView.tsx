// The record: every command and tool that ran, for whom, and which yes let it, newest first and searchable.

import type { RecordEntry, RecordPage, Workspace } from "@workstation/protocol";
import {
  Button,
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  ErrorLine,
  FilterBox,
  InfoTip,
  StatusIcon,
} from "@workstation/ui";
import { ChevronRightIcon, ScrollTextIcon } from "lucide-react";
import { useDeferredValue, useEffect, useState } from "react";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { dayName, time } from "./Timeline.tsx";

const PAGE = 100;

export function RecordView({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const now = useNow(60_000);
  const [query, setQuery] = useState("");
  const asked = useDeferredValue(query.trim());
  const [older, setOlder] = useState<RecordPage>();
  const url = `/api/record?count=${PAGE}&q=${encodeURIComponent(asked)}`;
  const { value, failed } = useFetched<RecordPage>(url, 15_000);
  // biome-ignore lint/correctness/useExhaustiveDependencies: other words begin a list of their own
  useEffect(() => setOlder(undefined), [asked]);
  const pages = [...(value?.entries ?? []), ...(older?.entries ?? [])];
  const entries = [...new Map(pages.map((item) => [item.id, item])).values()];
  const more = older === undefined ? value?.more : older.more;
  const showMore = async () => {
    const before = entries.at(-1)?.id;
    const response = await fetch(`${url}&before=${before}`);
    if (!response.ok) return;
    const page = (await response.json()) as RecordPage;
    setOlder({
      entries: [...(older?.entries ?? []), ...page.entries],
      more: page.more,
    });
  };
  const days = new Map<string, RecordEntry[]>();
  for (const entry of entries) {
    const day = dayName(entry.at, now);
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return (
    <>
      <div className="flex items-center gap-2">
        <FilterBox
          className="flex-1"
          label="Search the record"
          value={query}
          onChange={setQuery}
        />
        <InfoTip label="About the record">
          What ran, for whom, and the yes that let it. Agents can read it, not
          change it.
        </InfoTip>
      </div>
      {failed ? (
        <ErrorLine className="text-sm">
          Core did not answer with the record.
        </ErrorLine>
      ) : value === undefined ? null : entries.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ScrollTextIcon />
            </EmptyMedia>
            <EmptyTitle>
              {asked === "" ? "Nothing ran yet" : "Nothing found"}
            </EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : null}
      {[...days].map(([day, of]) => (
        <section key={day} aria-label={day} className="flex flex-col gap-1">
          <h3 className="px-2 text-xs font-semibold text-foreground/80">
            {day}
          </h3>
          <ul className="flex flex-col">
            {of.map((entry) => (
              <li key={entry.id}>
                <Line
                  entry={entry}
                  onOpen={
                    workspace?.conversations.some(
                      (item) => item.id === entry.conversationId,
                    )
                      ? onOpen
                      : undefined
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {more ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-center"
          onClick={() => void showMore()}
        >
          Show more
        </Button>
      ) : null}
    </>
  );
}

const STATUS = {
  done: "done",
  failed: "failed",
  stopped: "stopped",
  refused: "stopped",
} as const;

function Line({
  entry,
  onOpen,
}: {
  entry: RecordEntry;
  onOpen: ((id: number) => void) | undefined;
}) {
  const { kind, who, text, tool, asked, yes, conversationId: id } = entry;
  const facts = [
    tool === undefined ? undefined : who,
    entry.times === undefined ? undefined : `${entry.times} times`,
    entry.outcome === "refused" ? "refused" : undefined,
  ].filter(Boolean);
  return (
    <details className="group/line rounded-lg open:bg-muted/50">
      <summary className="flex cursor-default list-none items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <StatusIcon
          status={
            kind === "yes"
              ? "done"
              : kind === "no"
                ? "stopped"
                : STATUS[entry.outcome ?? "done"]
          }
        />
        <span className="w-28 shrink-0 truncate font-medium">
          {kind === "ran" ? (tool ?? who) : "You"}
        </span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {text}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          <span className="hidden sm:inline">
            {facts.map((fact) => `${fact} · `)}
          </span>
          {time(entry.at)}
        </span>
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open/line:rotate-90" />
      </summary>
      <div className="flex flex-col gap-2 px-2 pt-1 pb-3 pl-8.5 text-sm">
        {text === "" ? null : (
          <pre className="max-h-80 overflow-auto font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
            {text}
          </pre>
        )}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs [&_dt]:text-muted-foreground">
          {kind !== "ran" ? null : (
            <>
              <dt>Ran by</dt>
              <dd>
                {id === undefined || onOpen === undefined ? (
                  who
                ) : (
                  <button
                    type="button"
                    className="underline underline-offset-2"
                    onClick={() => onOpen(id)}
                  >
                    {who}
                  </button>
                )}
              </dd>
            </>
          )}
          {asked === undefined ? null : (
            <>
              <dt>Asked by</dt>
              <dd>{asked}</dd>
            </>
          )}
          {yes === undefined ? null : (
            <>
              <dt>Your yes</dt>
              <dd className="whitespace-pre-wrap">
                {yes.at === undefined
                  ? "Older than this record"
                  : `${new Date(yes.at).toLocaleString()}: ${yes.text?.split("\n")[0]}`}
              </dd>
            </>
          )}
        </dl>
      </div>
    </details>
  );
}
