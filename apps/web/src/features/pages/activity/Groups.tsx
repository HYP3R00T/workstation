// Finished work by project, conversation, model, account, who asked, or day. Each row opens to what that kind is made of.
import type { WorkGroup, WorkGrouping, WorkPage } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { Inside } from "./Inside.tsx";
import { fullName, ThingName, type ThingOf } from "./things.tsx";
import { shareText, tokensText } from "./words.ts";

const COLUMNS =
  "grid grid-cols-[1rem_1.375rem_minmax(0,1fr)_4.25rem_3rem] items-center gap-x-2.5 px-3 @min-[38rem]:grid-cols-[1rem_1.375rem_minmax(0,1fr)_5.5rem_4rem_4.75rem_3rem]";
/** A column that a narrow page leaves out. */
const WIDE = "@max-[38rem]:hidden";

export function Groups({
  page,
  label,
  query,
  again,
  now,
  thingOf,
  onOpen,
}: {
  page: WorkPage;
  label: string | undefined;
  query: string;
  again: string;
  now: number;
  thingOf: ThingOf;
  onOpen: (id: number) => void;
}) {
  const { group } = page.filter;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const flip = (key: string) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  };
  return (
    <div className="-mx-3">
      <div
        aria-hidden
        className={cn(
          COLUMNS,
          "h-7 text-right text-[12.5px] text-muted-foreground",
        )}
      >
        <span className="col-span-2" />
        <span className="text-left">{label}</span>
        <span className={WIDE}>Answers</span>
        <span className={WIDE}>Failed</span>
        <span>Tokens</span>
        <span>Share</span>
      </div>
      <ul>
        {page.groups.map((item) => (
          <li key={item.key}>
            <GroupRow
              item={item}
              group={group}
              share={shareText(item.tokens, page.tokens)}
              open={open.has(item.key)}
              thingOf={thingOf}
              onFlip={() => flip(item.key)}
            />
            {open.has(item.key) ? (
              <Inside
                kind={group}
                of={item.key}
                {...{ query, again, now, thingOf, onOpen }}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function GroupRow({
  item,
  group,
  share,
  open,
  thingOf,
  onFlip,
}: {
  item: WorkGroup;
  group: WorkGrouping;
  share: string;
  open: boolean;
  thingOf: ThingOf;
  onFlip: () => void;
}) {
  const { answers, failed, tokens } = item;
  const thing = thingOf(group, item);
  const row = cn(
    COLUMNS,
    "h-12 w-full rounded-xl text-right text-sm tabular-nums",
  );
  const cells = (
    <>
      {answers === 0 ? (
        <span />
      ) : (
        <ChevronRightIcon
          className={cn(
            "size-4 text-muted-foreground transition-transform",
            open && "rotate-90",
          )}
        />
      )}
      <span className="flex justify-center">{thing.icon("size-5")}</span>
      <span className="flex min-w-0 text-[15px]">
        <ThingName thing={thing} />
      </span>
      <span className={cn(WIDE, "text-muted-foreground")}>
        {answers === 0 ? "" : answers.toLocaleString()}
      </span>
      <span className={cn(WIDE, "text-destructive")}>
        {failed === 0 ? "" : failed}
      </span>
      <span>{tokensText(tokens)}</span>
      <span className="text-muted-foreground">{share}</span>
    </>
  );
  return answers === 0 ? (
    <div className={row}>{cells}</div>
  ) : (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${fullName(thing)}: ${answers} answers, ${failed} failed, ${tokensText(tokens)} tokens, ${share}`}
      onClick={onFlip}
      className={cn(
        row,
        "outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      {cells}
    </button>
  );
}
