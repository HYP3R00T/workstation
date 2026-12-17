// Preferences, Usage: what this machine's agents have spent, from Core's ledger. Totals, then by project, by model, the
// conversations that spent most, and by tool. Cost is what the providers' price lists say; a subscription's real cost
// differs.
import type { Usage, UsageBreakdown } from "@workstation/protocol";
import { Button, EmptyState, SettingsGroup } from "@workstation/ui";
import { CoinsIcon, RefreshCwIcon } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { money, shortCount } from "@/features/chat/UsageChip.tsx";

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
      <EmptyState
        icon={<CoinsIcon />}
        title="Nothing spent yet"
        description="What your agents spend shows here once they answer."
      />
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
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Read again"
          title="Read again"
          onClick={() => void load()}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      <p className="-mt-3 text-xs text-muted-foreground">
        {shortCount(total.cacheRead)} tokens read from the providers' caches,{" "}
        {shortCount(total.cacheWrite)} written to them. Cost is at the
        providers' listed prices; a subscription bills differently.
      </p>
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

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-muted/40 px-4 py-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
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
            <span
              className={
                mono
                  ? "min-w-0 flex-1 truncate font-mono text-xs"
                  : "min-w-0 flex-1 truncate"
              }
              title={row.hint}
            >
              {row.label}
            </span>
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
