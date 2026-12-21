// Usage: what this machine's agents have spent, from Core's ledger. Totals, then by project, by model, the
// work ledger's last week by kind and model, the conversations that spent most, and by tool. Cost is what the providers' price lists say; a subscription's real cost
// differs.
import type { OutcomeRow, Usage, UsageBreakdown } from "@workstation/protocol";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Hint,
  IconButton,
  Section,
  SettingsGroup,
} from "@workstation/ui";
import { CoinsIcon, RefreshCwIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { money, shortCount } from "@/features/chat/UsageChip.tsx";
import { useUsageDays } from "@/features/machines/use-machine.ts";

/** What a row is ranked and drawn by: its cost, or its tokens where nothing has a price. */
function measure(priced: boolean) {
  return (usage: Usage) => (priced ? usage.cost : usage.totalTokens);
}

export function UsagePage() {
  const [data, setData] = useState<UsageBreakdown>();
  const [problem, setProblem] = useState<string>();
  const load = useCallback(async () => {
    setProblem(undefined);
    const response = await fetch("/api/usage/breakdown").catch(() => undefined);
    if (response?.ok !== true) {
      setProblem("Core did not answer with its usage.");
      return;
    }
    setData((await response.json()) as UsageBreakdown);
  }, []);
  useEffect(() => void load(), [load]);
  if (problem !== undefined)
    return (
      <p role="alert" className="text-sm text-destructive">
        {problem}
      </p>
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
  const models = Object.entries(data.summary.models)
    .filter(([, usage]) => usage.totalTokens > 0 || usage.cost > 0)
    .sort((a, b) => by(b[1]) - by(a[1]));
  const tools = Object.entries(data.summary.tools)
    .filter(([, usage]) => usage.totalTokens > 0 || usage.cost > 0)
    .sort((a, b) => by(b[1]) - by(a[1]));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-3">
        <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label="Cost" value={money(total.cost)} />
          <Tile label="Tokens" value={shortCount(total.totalTokens)} />
          <Tile label="Input" value={shortCount(total.input)} />
          <Tile label="Output" value={shortCount(total.output)} />
        </div>
        <IconButton label="Read again" onClick={() => void load()}>
          <RefreshCwIcon />
        </IconButton>
      </div>
      <p className="-mt-3 text-xs text-muted-foreground">
        {shortCount(total.cacheRead)} tokens read from the providers' caches,{" "}
        {shortCount(total.cacheWrite)} written to them. Cost is at the
        providers' listed prices; a subscription bills differently.
      </p>
      <PerDay />
      <Section title="By project">
        <Bars
          rows={data.projects.map((row) => ({
            key: row.projectId ?? (row.deleted ? "deleted" : "none"),
            label: row.name,
            hint: row.deleted
              ? undefined
              : `${row.conversations} conversation${row.conversations === 1 ? "" : "s"}`,
            usage: row.usage,
          }))}
          by={by}
          priced={priced}
        />
      </Section>
      <Section title="By model">
        <Bars
          rows={models.map(([key, usage]) => ({ key, label: key, usage }))}
          by={by}
          priced={priced}
          mono
        />
      </Section>
      {data.outcomes === undefined ? null : (
        <Section
          title="Work, last 7 days"
          info="Each finished piece of work in the ledger, by kind and the model that did it: good, ok, redo (the same task came back within a day) or failed."
        >
          <Outcomes rows={data.outcomes} />
        </Section>
      )}
      <Section title="Conversations that spent most">
        <Bars
          rows={data.conversations.map((row) => ({
            key: String(row.id),
            label: row.title,
            hint: Object.keys(row.models).join(", "),
            usage: row.usage,
          }))}
          by={by}
          priced={priced}
        />
      </Section>
      {tools.length === 0 ? null : (
        <Section title="By tool">
          <Bars
            rows={tools.map(([key, usage]) => ({ key, label: key, usage }))}
            by={by}
            priced={priced}
            mono
          />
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

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-muted/40 px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
    </div>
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
          className="flex flex-col gap-1.5 px-4 py-2.5 text-sm"
        >
          <div className="flex items-baseline gap-3">
            <Hint
              label={row.hint}
              render={
                <span
                  className={
                    mono
                      ? "min-w-0 flex-1 truncate font-mono text-xs"
                      : "min-w-0 flex-1 truncate"
                  }
                />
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

/** The last fortnight as bars, today last and darkest; days before Core started counting are left blank. */
function PerDay() {
  const days = useUsageDays();
  if (days === undefined) return null;
  const known = days.filter((day) => day.tokens !== undefined);
  const most = Math.max(1, ...known.map((day) => day.tokens ?? 0));
  const week = days.slice(-7).reduce((sum, day) => sum + (day.tokens ?? 0), 0);
  const first = known[0]?.date;
  const label = (date: string) =>
    new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  return (
    <section aria-label="Tokens per day" className="flex flex-col gap-2">
      <div className="flex items-baseline gap-3">
        <h3 className="flex-1 text-sm font-medium">Tokens per day</h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {shortCount(week)} in the last 7 days
        </span>
      </div>
      <div className="flex flex-col gap-2 rounded-xl bg-card p-4">
        <div className="flex h-32 items-end gap-1.5">
          {days.map((day, index) => {
            const today = index === days.length - 1;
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
                      today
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
      </div>
    </section>
  );
}
