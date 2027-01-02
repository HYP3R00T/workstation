// What was done: the filters, then all they let through as one number, a line over the period and groups that open to
// their answers. Every filter holds for all of it. What ran outside the answers has the last row.
import type {
  WorkAsker,
  WorkGroup,
  WorkGrouping,
  WorkPage,
  Workspace,
} from "@workstation/protocol";
import { Button, cn, ErrorLine, Segmented } from "@workstation/ui";
import { ChevronRightIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { useNow } from "@/lib/use-now.ts";
import { Answers, More } from "./Answers.tsx";
import { Apart } from "./Apart.tsx";
import { Errors } from "./Errors.tsx";
import { Filters } from "./Filters.tsx";
import {
  choose,
  clearFilters,
  filters,
  grouping,
  narrowed,
  queryOf,
} from "./filters.ts";
import { TokenLine } from "./TokenLine.tsx";
import { useEnded, useLate, useNames, useWork } from "./use-work.ts";
import { ASKER, comparison, dateText, dayText, tokensText } from "./words.ts";

const GROUPS: { value: WorkGrouping; label: string }[] = [
  { value: "project", label: "Project" },
  { value: "conversation", label: "Conversation" },
  { value: "model", label: "Model" },
  { value: "by", label: "Started by" },
  { value: "day", label: "Day" },
];

const MANY = 50;
/** How long the owner has stopped typing before Core is asked. */
const TYPED = 250;

export function Done({
  workspace,
  onOpen,
}: {
  workspace: Workspace | undefined;
  onOpen: (id: number) => void;
}) {
  const now = useNow(60_000);
  const chosen = filters.use();
  const group = grouping.use();
  const again = useEnded(workspace);
  const q = useLate(chosen.q, TYPED);
  const query = queryOf({ ...chosen, q }, { group });
  const [count, setCount] = useState(MANY);
  const { value: page, failed } = useWork<WorkPage>(
    `/api/work?${query}&count=${count}`,
    again,
  );
  const modelName = useNames(
    [
      ...(page?.choices.model ?? []).map(({ key }) => key),
      ...(chosen.model === undefined ? [] : [chosen.model]),
    ].filter((key) => key !== ""),
  );
  const nothing = page !== undefined && page.answers + page.tokens === 0;
  return (
    <section
      aria-label="Finished work"
      className="mt-7 border-t border-foreground/8 pt-4.5"
    >
      <Filters
        chosen={chosen}
        choices={page?.choices}
        projectName={(id) =>
          workspace?.projects.find((item) => item.id === id)?.name
        }
        modelName={modelName}
      />
      {failed ? (
        <ErrorLine className="mt-4 text-sm">
          Core did not answer with finished work.
        </ErrorLine>
      ) : null}
      {chosen.failed ? (
        <Errors workspace={workspace} q={q} now={now} onOpen={onOpen} />
      ) : null}
      {page === undefined ? null : (
        <>
          <Total page={page} nothing={nothing} />
          {nothing && chosen.part === undefined ? null : (
            <TokenLine
              line={page.line}
              step={page.step}
              part={chosen.part}
              now={now}
            />
          )}
          {nothing ? null : (
            <>
              <div className="mt-6 mb-1.5 flex flex-wrap items-center gap-3 text-[13.5px] text-muted-foreground">
                Group by
                {/* On a phone it is wider than the page, and moves by itself. */}
                <div className="max-w-full overflow-x-auto">
                  <Segmented
                    label="Group by"
                    value={group}
                    options={GROUPS}
                    onChange={grouping.set}
                  />
                </div>
              </div>
              <Groups
                // Another question folds them all.
                key={query}
                page={page}
                group={group}
                query={query}
                again={again}
                now={now}
                modelName={modelName}
                onOpen={onOpen}
              />
              {page.more ? (
                <More onClick={() => setCount(count + MANY)} />
              ) : null}
            </>
          )}
          {page.apart ? (
            <Apart key={`a${query}`} query={query} again={again} now={now} />
          ) : null}
        </>
      )}
    </section>
  );
}

function Total({ page, nothing }: { page: WorkPage; nothing: boolean }) {
  const chosen = filters.use();
  const { tokens, answers, failed, since } = page;
  const some = narrowed(chosen);
  const against =
    some && chosen.failed
      ? undefined
      : comparison(chosen.period, tokens, page.before);
  return (
    <div
      role="status"
      className="mt-5.5 flex flex-wrap items-baseline gap-x-5.5 gap-y-1 text-sm text-muted-foreground tabular-nums"
    >
      {nothing ? (
        <span className="py-1 text-[14.5px]">
          {some
            ? "No work fits these filters."
            : chosen.period === "all"
              ? "Nothing was done yet."
              : chosen.period === "today"
                ? "Nothing was done today yet."
                : "Nothing was done in this time."}
        </span>
      ) : (
        <>
          <strong className="text-3xl leading-tight font-medium tracking-tight text-foreground">
            {tokensText(tokens)} tokens
          </strong>
          {answers === 0 ? null : (
            <span>
              {answers.toLocaleString()} answer{answers === 1 ? "" : "s"}
            </span>
          )}
          {failed === 0 ? null : (
            <span className="text-destructive">{failed} failed</span>
          )}
          {against === undefined ? null : <span>{against}</span>}
          {since === undefined ? null : (
            <span>
              since {dateText(since.tokens)}
              {dateText(since.answers) === dateText(since.tokens)
                ? ""
                : `, answers since ${dateText(since.answers)}`}
            </span>
          )}
        </>
      )}
      {chosen.part === undefined ? null : (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Show more than ${chosen.part.label}`}
          className="self-center bg-primary/10 text-foreground hover:bg-primary/15"
          onClick={() => choose({ part: undefined })}
        >
          {chosen.part.label}
          <XIcon />
        </Button>
      )}
      {some ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-center text-muted-foreground"
          onClick={clearFilters}
        >
          Clear filters
        </Button>
      ) : null}
    </div>
  );
}

const COLUMNS =
  "grid grid-cols-[1rem_minmax(0,1fr)_4.5rem_3rem] items-center gap-x-2.5 px-3 @min-[38rem]:grid-cols-[1rem_minmax(0,1fr)_6rem_5rem_4.75rem_3rem]";
/** A column that a narrow page leaves out. */
const WIDE = "@max-[38rem]:hidden";

function Groups({
  page,
  group,
  query,
  again,
  now,
  modelName,
  onOpen,
}: {
  page: WorkPage;
  group: WorkGrouping;
  query: string;
  again: string;
  now: number;
  modelName: (key: string) => string;
  onOpen: (id: number) => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const nameOf = ({ key, name, earlier }: WorkGroup): string =>
    earlier
      ? "From before answers were kept"
      : group === "project"
        ? key === "none"
          ? "No project"
          : (name ?? "A deleted project")
        : group === "conversation"
          ? (name ?? "A deleted conversation")
          : key === ""
            ? "Not known"
            : group === "model"
              ? modelName(key)
              : group === "by"
                ? (ASKER[key as WorkAsker] ?? key)
                : dayText(Number(key), now);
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
        <span />
        <span className="text-left">
          {GROUPS.find(({ value }) => value === group)?.label}
        </span>
        <span className={WIDE}>Answers</span>
        <span className={WIDE}>Failed</span>
        <span>Tokens</span>
        <span>Share</span>
      </div>
      <ul>
        {page.groups.map((item) => {
          const name = nameOf(item);
          const share =
            page.tokens === 0 ? 0 : (item.tokens / page.tokens) * 100;
          const shareText =
            share > 0 && share < 1 ? "<1%" : `${Math.round(share)}%`;
          const shown = open.has(item.key);
          const cells = (
            <>
              {item.answers === 0 ? (
                <span />
              ) : (
                <ChevronRightIcon
                  className={cn(
                    "size-4 text-muted-foreground transition-transform",
                    shown && "rotate-90",
                  )}
                />
              )}
              <span className="truncate text-left text-[15px]">{name}</span>
              <span className={cn(WIDE, "text-muted-foreground")}>
                {item.answers === 0 ? "" : item.answers.toLocaleString()}
              </span>
              <span className={cn(WIDE, "text-destructive")}>
                {item.failed === 0 ? "" : item.failed}
              </span>
              <span>{tokensText(item.tokens)}</span>
              <span className="text-muted-foreground">{shareText}</span>
            </>
          );
          const row = cn(
            COLUMNS,
            "h-11.5 w-full rounded-xl text-right text-sm tabular-nums",
          );
          return (
            <li key={item.key}>
              {item.answers === 0 ? (
                <div className={row}>{cells}</div>
              ) : (
                <button
                  type="button"
                  aria-expanded={shown}
                  aria-label={`${name}: ${item.answers} answers, ${item.failed} failed, ${tokensText(item.tokens)} tokens, ${shareText}`}
                  onClick={() => flip(item.key)}
                  className={cn(
                    row,
                    "outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring",
                  )}
                >
                  {cells}
                </button>
              )}
              {shown ? (
                <Answers
                  query={`${query}&key=${encodeURIComponent(item.key)}`}
                  group={group}
                  again={again}
                  now={now}
                  modelName={modelName}
                  onOpen={onOpen}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
