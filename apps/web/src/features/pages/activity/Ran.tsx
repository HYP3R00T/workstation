// One line of the record: a command or a tool that ran, or what the owner agreed to, and how it ended. It opens to the
// whole of it: for whom it ran, why it failed, and the yes that let it.
import type { RecordEntry } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { Fragment } from "react";

/** How it ended, where that is not simply done. */
function endOf({ kind, outcome, yes, times }: RecordEntry): string {
  if (kind === "yes") return "you said yes";
  if (kind === "no") return "you said no";
  return [
    times === undefined ? undefined : `${times} times`,
    outcome === undefined || outcome === "done" ? undefined : outcome,
    yes === undefined ? undefined : "you said yes",
  ]
    .filter(Boolean)
    .join(", ");
}

const moment = (at: number) => new Date(at).toLocaleString();

export function Ran({
  entry,
  when,
}: {
  entry: RecordEntry;
  /** Said at the end, and who ran it in place of the tool, where nothing round it tells them. */
  when?: string;
}) {
  const { kind, who, text, tool, asked, yes, why, heldBy, helper } = entry;
  const facts: [string, string | undefined][] = [
    ["When", moment(entry.at)],
    ["Ran by", kind === "ran" ? who : undefined],
    ["Tool", tool],
    ["Helper", helper],
    ["Asked by", asked],
    ["Why", why],
    ["Held back by", heldBy],
    [
      "Your yes",
      yes === undefined
        ? undefined
        : yes.at === undefined
          ? "Older than this record"
          : `${moment(yes.at)}: ${yes.text?.split("\n")[0]}`,
    ],
  ];
  return (
    <details className="group/line rounded-lg open:bg-foreground/4">
      <summary className="grid cursor-default list-none grid-cols-[6rem_minmax(0,1fr)_auto] gap-x-3.5 rounded-lg px-2 py-1 outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring @min-[38rem]:grid-cols-[7.5rem_minmax(0,1fr)_auto]">
        <span className="truncate">
          {kind !== "ran" ? "You" : when === undefined ? (tool ?? who) : who}
        </span>
        <span className="truncate text-foreground/85">{text}</span>
        <span
          className={cn(
            "tabular-nums",
            entry.outcome === "failed" && "text-destructive",
          )}
        >
          {[endOf(entry), when].filter(Boolean).join(" · ")}
        </span>
      </summary>
      <div className="flex flex-col gap-2 px-2 pt-1 pb-3">
        {text === "" ? null : (
          <pre className="max-h-80 overflow-auto font-mono text-xs whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]">
            {text}
          </pre>
        )}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px] [&_dd]:text-foreground">
          {facts.map(([name, value]) =>
            value === undefined ? null : (
              <Fragment key={name}>
                <dt>{name}</dt>
                <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </Fragment>
            ),
          )}
        </dl>
      </div>
    </details>
  );
}
