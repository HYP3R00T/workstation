// The pop-up of today's tokens: today against an ordinary day, the last seven days, which models, and how much of
// each subscription is used.
import type { UsageDay } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { useState } from "react";
import { ThinBar } from "@/components/ThinBar.tsx";
import { useModelNames } from "@/features/agent/models/model-names.ts";
import { SubscriptionShare } from "@/features/pages/usage/SubscriptionShare.tsx";
import {
  againstAverage,
  averageBefore,
} from "@/features/pages/usage/usage-text.ts";
import { compactTokens, useOtherSubscriptions } from "@/state/core/machine.ts";

const MODELS = 4;

export function TokensPopup({ days }: { days: readonly UsageDay[] }) {
  const subscriptions = useOtherSubscriptions();
  const today = days.at(-1);
  const average = averageBefore(days);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xl font-semibold tabular-nums">
          {compactTokens(today?.tokens ?? 0)} today
        </span>
        {average === undefined || !today?.tokens ? null : (
          <span className="text-muted-foreground">
            {againstAverage(today.tokens, average)}
          </span>
        )}
      </div>
      <Week days={days.slice(-7)} average={average} />
      <Models day={today} />
      {subscriptions.map((item) => (
        <SubscriptionShare key={item.provider} item={item} />
      ))}
    </div>
  );
}

const dayName = (date: string, form: "short" | "long") =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: form });

/** Seven bars and the average day as a dashed line; the pointer on a bar shows that day's number. */
function Week({
  days,
  average,
}: {
  days: readonly UsageDay[];
  average: number | undefined;
}) {
  const [over, setOver] = useState<string>();
  const most = Math.max(1, average ?? 0, ...days.map((day) => day.tokens ?? 0));
  const shown = days.find((day) => day.date === over);
  return (
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground tabular-nums">
        {shown === undefined
          ? "Last 7 days"
          : `${dayName(shown.date, "long")}: ${shown.tokens === undefined ? "not counted" : `${compactTokens(shown.tokens)} tokens`}`}
      </span>
      <div
        role="img"
        aria-label={`Tokens per day: ${days.map((day) => `${dayName(day.date, "short")} ${day.tokens === undefined ? "not counted" : compactTokens(day.tokens)}`).join(", ")}`}
        className="relative flex h-16"
        onPointerLeave={() => setOver(undefined)}
      >
        {days.map((day, index) => (
          <div
            key={day.date}
            // The whole column takes the pointer, not only a low bar; the space between two belongs to one of them.
            className="flex h-full flex-1 items-end px-1"
            onPointerEnter={() => setOver(day.date)}
          >
            <div
              className={cn(
                "w-full rounded-t-sm",
                index === days.length - 1
                  ? "bg-foreground/80"
                  : over === day.date
                    ? "bg-foreground/45"
                    : "bg-foreground/25",
              )}
              style={{
                height: `${((day.tokens ?? 0) / most) * 100}%`,
                minHeight: day.tokens ? 2 : 0,
              }}
            />
          </div>
        ))}
        {average === undefined ? null : (
          <div
            className="pointer-events-none absolute inset-x-0 border-foreground/50 border-t border-dashed"
            style={{ bottom: `${(average / most) * 100}%` }}
          />
        )}
      </div>
      <div aria-hidden className="flex text-muted-foreground">
        {days.map((day) => (
          <span key={day.date} className="flex-1 text-center">
            {dayName(day.date, "short")}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Today by model, the largest first; past a few, the rest together. */
function Models({ day }: { day: UsageDay | undefined }) {
  const all = Object.entries(day?.models ?? {})
    .map(([key, usage]) => ({ key, tokens: usage.totalTokens }))
    .filter((item) => item.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  const providers = [
    ...new Set(all.map((item) => item.key.split("/")[0] ?? "")),
  ];
  const names = useModelNames(providers.map((id) => [id, id] as const));
  if (all.length === 0) return null;
  const total = all.reduce((sum, item) => sum + item.tokens, 0);
  const few = all.length <= MODELS ? all : all.slice(0, MODELS - 1);
  const rest = total - few.reduce((sum, item) => sum + item.tokens, 0);
  const rows = [
    ...few.map((item) => ({
      ...item,
      name: names[item.key] ?? item.key.split("/").slice(1).join("/"),
    })),
    ...(rest > 0
      ? [{ key: "", name: `${all.length - few.length} more`, tokens: rest }]
      : []),
  ];
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((item) => (
        <div key={item.key} className="flex flex-col gap-1">
          <div className="flex justify-between gap-3">
            <span className="min-w-0 truncate">{item.name}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {compactTokens(item.tokens)}
            </span>
          </div>
          <ThinBar share={item.tokens / total} />
        </div>
      ))}
    </div>
  );
}
