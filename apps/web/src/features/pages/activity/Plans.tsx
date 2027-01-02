// How much is used of every plan, each account with its windows and when they start over, and what paid keys cost, where
// one is used.
import type { SubscriptionUsage } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { type ReactNode, useEffect, useRef } from "react";
import { LEVEL_TEXT, type Level, levelOf } from "@/lib/level.ts";
import { useNow } from "@/lib/use-now.ts";
import { useSpending, useSubscriptions } from "@/state/core/machine.ts";
import {
  checkPlans,
  plansByProvider,
  useClaudePlans,
} from "@/state/core/plans.ts";
import { useClaudeHere } from "@/state/settings/programs.ts";
import { resetTime, windowName } from "./usage-text.ts";

const money = (dollars: number) =>
  dollars.toLocaleString("en-US", { style: "currency", currency: "USD" });

export function Plans() {
  const now = useNow(60_000);
  const { plans } = useClaudePlans(useClaudeHere());
  const providers = plansByProvider(useSubscriptions(), plans);
  const spending = useSpending();
  // Each account nobody spoke of lately is asked once as the page opens, when they are known.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || plans.length === 0) return;
    asked.current = true;
    void checkPlans(plans);
  }, [plans]);
  const paid = spending !== undefined && spending.month > 0;
  if (providers.length === 0 && !paid) return null;
  return (
    <section aria-labelledby="activity-plans">
      <h2
        id="activity-plans"
        className="flex h-13 items-center text-[15px] font-medium"
      >
        Plans
      </h2>
      <dl className="flex flex-col gap-0.5">
        {providers.flatMap(({ provider, name, accounts }) =>
          accounts.map((account) => (
            <Account
              key={`${provider} ${account.id}`}
              name={accounts.length === 1 ? name : `${name} · ${account.name}`}
              usage={account.usage}
              now={now}
            />
          )),
        )}
        {paid ? (
          <>
            <Spent
              name="Paid keys today"
              spent={spending.today}
              limit={spending.dayLimit}
            />
            <Spent
              name="Paid keys this month"
              spent={spending.month}
              limit={spending.monthLimit}
            />
          </>
        ) : null}
      </dl>
    </section>
  );
}

function Account({
  name,
  usage,
  now,
}: {
  name: string;
  usage: SubscriptionUsage;
  now: number;
}) {
  const known = usage.windows.filter(
    ({ usedPercent }) => usedPercent !== undefined,
  );
  if (usage.out !== undefined)
    return (
      <Fact
        name={name}
        aside={`until ${resetTime(usage.out.until, now)}`}
        level={3}
      >
        At its limit
      </Fact>
    );
  if (known.length === 0)
    return (
      <Fact name={name} level={0}>
        <span className="text-muted-foreground">Not known yet</span>
      </Fact>
    );
  return known.map(({ hours, usedPercent = 0, resetsAt }) => (
    <Fact
      key={hours}
      name={`${name}, ${hours === 168 ? "week" : windowName(hours)}`}
      aside={
        resetsAt === undefined ? undefined : `until ${resetTime(resetsAt, now)}`
      }
      level={levelOf(usedPercent)}
    >
      {Math.min(100, Math.round(usedPercent))}%
    </Fact>
  ));
}

const Spent = ({
  name,
  spent,
  limit,
}: {
  name: string;
  spent: number;
  limit: number | undefined;
}) => (
  <Fact
    name={name}
    level={limit === undefined ? 0 : levelOf((spent / limit) * 100)}
  >
    {money(spent)}
    {limit === undefined ? "" : ` of ${money(limit)}`}
  </Fact>
);

function Fact({
  name,
  aside,
  level,
  children,
}: {
  name: string;
  aside?: string | undefined;
  level: Level;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-7 items-baseline gap-x-3 text-sm tabular-nums">
      <dt className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        {name}
        {aside === undefined ? null : (
          <span className="text-[13px] text-muted-foreground">{aside}</span>
        )}
      </dt>
      <dd className={cn("shrink-0", LEVEL_TEXT[level])}>{children}</dd>
    </div>
  );
}
