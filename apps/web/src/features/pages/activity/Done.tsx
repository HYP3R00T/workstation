// What was done: the filters, then all they let through as one number, its graph over the period and groups that open to
// what they are made of. Every filter holds for all of it. What ran outside the answers has the last row.
import type { WorkGrouping, WorkPage, Workspace } from "@workstation/protocol";
import { Button, ErrorLine, Segmented } from "@workstation/ui";
import { XIcon } from "lucide-react";
import { Apart } from "./Apart.tsx";
import { Errors } from "./Errors.tsx";
import { Filters } from "./Filters.tsx";
import {
  choose,
  clearFilters,
  filters,
  grouping,
  narrowed,
} from "./filters.ts";
import { Groups } from "./Groups.tsx";
import { TokenLine } from "./TokenLine.tsx";
import type { ThingOf } from "./things.tsx";
import type { DonePage } from "./use-work.ts";
import { comparison, dateText, tokensText } from "./words.ts";

const GROUPS: { value: WorkGrouping; label: string }[] = [
  { value: "project", label: "Project" },
  { value: "conversation", label: "Conversation" },
  { value: "model", label: "Model" },
  { value: "account", label: "Account" },
  { value: "by", label: "Started by" },
  { value: "day", label: "Day" },
];

export function Done({
  workspace,
  done,
  thingOf,
  now,
  onOpen,
}: {
  workspace: Workspace | undefined;
  done: DonePage;
  thingOf: ThingOf;
  now: number;
  onOpen: (id: number) => void;
}) {
  const chosen = filters.use();
  const { page, old, failed, query, again, q, group, rest } = done;
  const nothing = page !== undefined && page.answers + page.tokens === 0;
  return (
    <section
      aria-label="Finished work"
      className="mt-7 border-t border-foreground/8 pt-4.5"
    >
      <Filters chosen={chosen} choices={page?.choices} thingOf={thingOf} />
      {failed ? (
        <ErrorLine className="mt-4 text-sm">
          Core did not answer with finished work.
        </ErrorLine>
      ) : null}
      {old ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Finished work shows once Workstation has started again: this page is
          newer than the Core that runs.
        </p>
      ) : null}
      {chosen.failed ? (
        <Errors workspace={workspace} q={q} now={now} onOpen={onOpen} />
      ) : null}
      {page === undefined ? null : (
        <>
          <Total page={page} nothing={nothing} />
          {nothing && chosen.part === undefined ? null : (
            <TokenLine
              page={page}
              part={chosen.part}
              now={now}
              thingOf={thingOf}
            />
          )}
          {nothing ? null : (
            <>
              <div className="mt-5 mb-1.5 flex flex-wrap items-center gap-3 text-[13.5px] text-muted-foreground">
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
                label={
                  GROUPS.find(({ value }) => value === page.filter.group)?.label
                }
                {...{ page, query, again, now, thingOf, onOpen }}
              />
              {rest(page.groups.length + page.left)}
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
