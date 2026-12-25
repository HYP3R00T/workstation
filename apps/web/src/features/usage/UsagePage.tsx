// Usage: what this machine's agents have spent, from Core's ledger. For a period you pick: the totals, each day and by
// model. Then, for all time, by project, the conversations that spent most and by tool, and the work ledger's last week
// by kind and model. Cost is what the providers' price lists say; a subscription's real cost differs.

import type {
  OutcomeRow,
  Usage,
  UsageBreakdown,
  UsageDay,
} from "@workstation/protocol";
import {
  cn,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  ErrorLine,
  Hint,
  IconButton,
  InfoTip,
  Section,
  Segmented,
  SettingsGroup,
} from "@workstation/ui";
import { CoinsIcon, RefreshCwIcon } from "lucide-react";
import { useEffect } from "react";
import { money, shortCount } from "@/features/chat/UsageChip.tsx";
import { createStore } from "@/lib/store.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { readUsageDays, useUsageDays } from "@/state/machine.ts";
import { openProjectPage } from "@/state/project-page.ts";
import { useShell } from "@/state/shell.ts";

type Period = "1" | "7" | "30" | "all";
const PERIODS: { value: Period; label: string }[] = [
  { value: "1", label: "Today" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "all", label: "All time" },
];

const periodStore = createStore<Period>("7");

const ZERO: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: 0,
};

/** Every number of `list` added up. */
function sum(list: readonly Usage[]): Usage {
  const total = { ...ZERO };
  for (const usage of list)
    for (const key of Object.keys(total) as (keyof Usage)[])
      total[key] += usage[key];
  return total;
}

/** What some days spent by model, and how many tokens of theirs were counted before Core split days by model. */
function byModel(days: readonly UsageDay[]) {
  const models: Record<string, Usage> = {};
  for (const day of days)
    for (const [model, usage] of Object.entries(day.models ?? {}))
      models[model] = sum([models[model] ?? ZERO, usage]);
  const split = sum(Object.values(models));
  const tokens = days.reduce((all, day) => all + (day.tokens ?? 0), 0);
  const cost = days.reduce((all, day) => all + (day.cost ?? 0), 0);
  return {
    models,
    split,
    tokens,
    cost,
    rest: {
      ...ZERO,
      totalTokens: Math.max(0, tokens - split.totalTokens),
      cost: Math.max(0, cost - split.cost),
    },
  };
}

/** What a row is ranked and drawn by: its cost, or its tokens where nothing has a price. */
function measure(priced: boolean) {
  return (usage: Usage) => (priced ? usage.cost : usage.totalTokens);
}

export function UsagePage({ onOpen }: { onOpen: (id: number) => void }) {
  const shell = useShell();
  /** Opens a project's Overview; nothing for spend outside every project. */
  const openerOf = (projectId: string | undefined) =>
    projectId === undefined
      ? undefined
      : () => {
          shell.selectActivity("conversations");
          openProjectPage(projectId, "overview");
        };
  const {
    value: data,
    failed,
    reload,
  } = useFetched<UsageBreakdown>("/api/usage/breakdown");
  const days = useUsageDays() ?? [];
  const period = periodStore.use();
  const load = () => {
    void readUsageDays();
    reload();
  };
  useEffect(() => void readUsageDays(), []);
  if (failed)
    return (
      <ErrorLine className="text-sm">
        Core did not answer with its usage.
      </ErrorLine>
    );
  if (data === undefined)
    return <p className="text-sm text-muted-foreground">Reading…</p>;
  const total = data.summary.total;
  if (total.totalTokens === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CoinsIcon />
          </EmptyMedia>
          <EmptyTitle>Nothing spent yet</EmptyTitle>
          <EmptyDescription>
            What your agents spend shows here once they answer.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  const priced = total.cost > 0;
  const by = measure(priced);
  const of = byModel(period === "all" ? [] : days.slice(-Number(period)));
  // A period that covers everything spent has the totals' own split, which is always whole.
  const all = period === "all" || of.tokens >= total.totalTokens * 0.99;
  const kinds = all ? total : of.split;
  const sent = kinds.input + kinds.cacheRead + kinds.cacheWrite;
  const models = Object.entries(all ? data.summary.models : of.models)
    .filter(([, usage]) => usage.totalTokens > 0 || usage.cost > 0)
    .sort((a, b) => by(b[1]) - by(a[1]))
    .map(([key, usage]) => ({ key, label: key, usage }));
  if (!all && of.rest.totalTokens > of.tokens / 100)
    models.push({
      key: "",
      label: "Counted before models were split by day",
      usage: of.rest,
    });
  const tools = Object.entries(data.summary.tools)
    .filter(([, usage]) => usage.totalTokens > 0 || usage.cost > 0)
    .sort((a, b) => by(b[1]) - by(a[1]));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Period"
          value={period}
          options={PERIODS}
          onChange={(next) => periodStore.set(next)}
        />
        <InfoTip label="About cost">
          At the providers' listed prices, whatever the sign-in. A subscription
          bills its own price, not this.
        </InfoTip>
        <span className="flex-1" />
        <IconButton label="Read again" onClick={load}>
          <RefreshCwIcon />
        </IconButton>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile
          label="Cost at list prices"
          value={money(all ? total.cost : of.cost)}
        />
        <Tile
          label="Tokens"
          value={shortCount(all ? total.totalTokens : of.tokens)}
        />
        <Tile
          label="Read from cache"
          hint={`${shortCount(kinds.cacheRead)} of ${shortCount(sent)} tokens sent. Cached tokens cost about a tenth.`}
          value={
            sent === 0 ? "–" : `${Math.round((kinds.cacheRead / sent) * 100)}%`
          }
        />
        <Tile
          label="Written"
          hint="Tokens the models wrote, thinking included."
          value={kinds.totalTokens === 0 ? "–" : shortCount(kinds.output)}
        />
      </div>
      <PerDay
        days={days}
        chosen={period === "all" ? days.length : Number(period)}
      />
      {models.length === 0 ? null : (
        <Section title="By model">
          <Bars rows={models} by={by} priced={priced} mono />
        </Section>
      )}
      <h2 className="-mb-3 text-xs font-semibold text-foreground/80">
        All time
      </h2>
      <Section title="By project">
        <Bars
          rows={data.projects.map((row) => ({
            key: row.projectId ?? (row.deleted ? "deleted" : "none"),
            label: row.name,
            hint: row.deleted
              ? undefined
              : `${row.conversations} conversation${row.conversations === 1 ? "" : "s"}`,
            usage: row.usage,
            open: openerOf(row.projectId),
          }))}
          by={by}
          priced={priced}
        />
      </Section>
      <Section title="Conversations that spent most">
        <Bars
          rows={data.conversations.map((row) => ({
            key: String(row.id),
            label: row.title,
            hint: Object.keys(row.models).join(", "),
            usage: row.usage,
            open: () => onOpen(row.id),
          }))}
          by={by}
          priced={priced}
        />
      </Section>
      {tools.length === 0 ? null : (
        <Section
          title="By tool"
          info="Background: models Workstation asks on its own, such as for titles and notes."
        >
          <Bars
            rows={tools.map(([key, usage]) => ({ key, label: key, usage }))}
            by={by}
            priced={priced}
            mono
          />
        </Section>
      )}
      {data.outcomes === undefined ? null : (
        <Section
          title="Work, last 7 days"
          info="Each finished piece of work in the ledger, by kind and the model that did it: good, ok, redo (the same task came back within a day) or failed."
        >
          <Outcomes rows={data.outcomes} />
        </Section>
      )}
    </div>
  );
}

const OUTCOME_FILL = {
  good: "bg-success",
  ok: "bg-success/45",
  redo: "bg-warning",
  failed: "bg-destructive",
} as const;

/** One row per kind and model: how many, and a bar split by how they went. */
function Outcomes({ rows }: { rows: OutcomeRow[] }) {
  return (
    <SettingsGroup>
      {rows.map((row) => (
        <div
          key={`${row.kind} ${row.model}`}
          className="flex flex-col gap-1.5 px-4 py-2.5 text-sm"
        >
          <div className="flex items-baseline gap-3">
            <span className="w-20 shrink-0 capitalize">{row.kind}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-xs">
              {row.model}
            </span>
            <Hint
              label={(["good", "ok", "redo", "failed"] as const)
                .filter((key) => row[key] > 0)
                .map((key) => `${row[key]} ${key}`)
                .join(", ")}
              render={
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums" />
              }
            >
              {row.count} · {shortCount(row.tokens)} tokens
            </Hint>
          </div>
          <div className="flex h-1 overflow-hidden rounded-full bg-foreground/[0.06]">
            {(["good", "ok", "redo", "failed"] as const).map((key) =>
              row[key] === 0 ? null : (
                <div
                  key={key}
                  className={`h-full ${OUTCOME_FILL[key]}`}
                  style={{ width: `${(row[key] / row.count) * 100}%` }}
                />
              ),
            )}
          </div>
        </div>
      ))}
    </SettingsGroup>
  );
}

function Tile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Hint
      label={hint}
      render={
        <div className="flex flex-col gap-1 rounded-xl bg-muted/40 px-4 py-3" />
      }
    >
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
    </Hint>
  );
}

/** One row each: its name, a bar against the largest, its cost and tokens. */
function Bars({
  rows,
  by,
  priced,
  mono = false,
}: {
  rows: {
    key: string;
    label: string;
    hint?: string | undefined;
    usage: Usage;
    /** Opens what the row names. */
    open?: (() => void) | undefined;
  }[];
  by: (usage: Usage) => number;
  priced: boolean;
  mono?: boolean;
}) {
  const most = Math.max(...rows.map((row) => by(row.usage)), 0);
  return (
    <SettingsGroup>
      {rows.map((row) => (
        <div
          key={row.key}
          className={cn(
            "relative flex flex-col gap-1.5 px-4 py-2.5 text-sm",
            row.open !== undefined && "hover:bg-accent",
          )}
        >
          <div className="flex items-baseline gap-3">
            <Hint
              label={row.hint}
              render={
                row.open === undefined ? (
                  <span
                    className={
                      mono
                        ? "min-w-0 flex-1 truncate font-mono text-xs"
                        : "min-w-0 flex-1 truncate"
                    }
                  />
                ) : (
                  // The button's area is the whole row, so a click anywhere on it opens.
                  <button
                    type="button"
                    onClick={row.open}
                    className="min-w-0 flex-1 truncate rounded-sm text-left outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
                  />
                )
              }
            >
              {row.label}
            </Hint>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {shortCount(row.usage.totalTokens)} tokens
            </span>
            {priced ? (
              <span className="w-20 shrink-0 text-right tabular-nums">
                {money(row.usage.cost)}
              </span>
            ) : null}
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-foreground/[0.06]">
            <div
              className="h-full rounded-full bg-primary/70"
              style={{
                width: `${most === 0 ? 0 : Math.max(1, (by(row.usage) / most) * 100)}%`,
              }}
            />
          </div>
        </div>
      ))}
    </SettingsGroup>
  );
}

/** The last thirty days as bars, those in the period darker; days before Core started counting are left blank. */
function PerDay({
  days,
  chosen,
}: {
  days: readonly UsageDay[];
  /** How many of the newest days the period covers. */
  chosen: number;
}) {
  if (days.length === 0) return null;
  const known = days.filter((day) => day.tokens !== undefined);
  const most = Math.max(1, ...known.map((day) => day.tokens ?? 0));
  const first = known[0]?.date;
  const helpers = known.find((day) => day.helpersFrom)?.date;
  const label = (date: string) =>
    new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  return (
    <section aria-label="Tokens per day" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Tokens per day</h3>
      <div className="flex flex-col gap-2 rounded-xl bg-card p-4">
        <div className="flex h-32 items-end gap-1.5">
          {days.map((day, index) => {
            const inside = index >= days.length - chosen;
            return (
              <Hint
                key={day.date}
                label={
                  day.tokens === undefined
                    ? `${label(day.date)}: not counted yet`
                    : `${label(day.date)}: ${shortCount(day.tokens)} tokens${
                        day.cost ? `, ${money(day.cost)}` : ""
                      }`
                }
                render={
                  <div className="flex h-full min-w-0 flex-1 flex-col justify-end" />
                }
              >
                {day.tokens === undefined ? (
                  <div className="h-1 rounded-sm bg-foreground/[0.04]" />
                ) : (
                  <div
                    className={
                      inside
                        ? "rounded-sm bg-foreground/80"
                        : "rounded-sm bg-foreground/20"
                    }
                    style={{
                      height: `${Math.max(2, ((day.tokens ?? 0) / most) * 100)}%`,
                    }}
                  />
                )}
              </Hint>
            );
          })}
        </div>
        <div className="flex justify-between text-[11px] text-muted-foreground">
          <span>{label(days[0]?.date ?? "")}</span>
          <span>
            Today
            {days.at(-1)?.tokens === undefined
              ? ""
              : `, ${shortCount(days.at(-1)?.tokens ?? 0)}`}
          </span>
        </div>
        {first !== undefined && first !== days[0]?.date ? (
          <p className="text-xs text-muted-foreground">
            Counted from {label(first)}, when Core started keeping days.
          </p>
        ) : null}
        {helpers === undefined ? null : (
          <p className="text-xs text-muted-foreground">
            From {label(helpers)} on, the tokens of Claude Code's helpers count
            too. The days before it were counted without them.
          </p>
        )}
      </div>
    </section>
  );
}
