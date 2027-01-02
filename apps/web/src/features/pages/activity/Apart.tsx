// What ran outside every answer, newest first: hooks, widgets and studios, what the owner allowed or changed, work that
// moved to another subscription, and programs Linux ended for memory. With the answers' own steps it is the whole record.
import type { ActivityEvent, WorkApart } from "@workstation/protocol";
import { cn, ErrorLine } from "@workstation/ui";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { Ran } from "./Ran.tsx";
import { useWork } from "./use-work.ts";
import { More } from "./WorkLine.tsx";
import { whenText } from "./words.ts";

const COUNT = 20;

export function Apart({
  query,
  again,
  now,
}: {
  query: string;
  again: string;
  now: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-mx-3 flex h-11 w-[calc(100%+1.5rem)] items-center gap-2.5 rounded-xl px-3 text-left text-sm text-muted-foreground outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRightIcon
          className={cn("size-4 transition-transform", open && "rotate-90")}
        />
        Outside any answer
        <span className="truncate text-[13px] @max-[38rem]:hidden">
          Hooks, widgets, studios, and what you allowed or changed
        </span>
      </button>
      {open ? <Lines query={query} again={again} now={now} /> : null}
    </div>
  );
}

function Lines({
  query,
  again,
  now,
}: {
  query: string;
  again: string;
  now: number;
}) {
  const [count, setCount] = useState(COUNT);
  const { value, failed } = useWork<WorkApart>(
    `/api/work/apart?${query}&count=${count}`,
    again,
  );
  if (value === undefined)
    return failed ? (
      <ErrorLine className="ml-8 text-sm">
        Core did not answer with the record.
      </ErrorLine>
    ) : null;
  return (
    <div className="mb-3 ml-2 border-l border-foreground/10 pl-2 text-[13.5px] text-muted-foreground">
      {value.lines.map((line) =>
        "entry" in line ? (
          <Ran
            key={`r${line.entry.id}`}
            entry={line.entry}
            when={whenText(line.at, now)}
          />
        ) : (
          <div
            key={`e${line.event.id}`}
            className="flex justify-between gap-x-3.5 px-2 py-1"
          >
            <span
              className={cn(
                "truncate",
                line.event.outcome === "failed"
                  ? "text-destructive"
                  : "text-foreground/85",
              )}
            >
              {said(line.event)}
            </span>
            <span className="shrink-0 tabular-nums">
              {whenText(line.at, now)}
            </span>
          </div>
        ),
      )}
      {value.more ? <More onClick={() => setCount(count + COUNT * 2)} /> : null}
    </div>
  );
}

const said = ({ kind, title, model, text }: ActivityEvent): string =>
  kind === "switch"
    ? `Work moved from ${title} to ${model}${text === undefined ? "" : `: it was ${text}`}`
    : [title, text].filter(Boolean).join(": ");
