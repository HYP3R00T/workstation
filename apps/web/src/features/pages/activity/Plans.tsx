// How much is used of every plan, each account with its windows and when they start over, and what paid keys cost, where
// one is used.
import type { SubscriptionUsage } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import { KeyRoundIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { ProviderLogo } from "@/features/agent/models/ProviderLogo.tsx";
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
      <ul className="flex flex-col gap-4">
        {providers.flatMap(({ provider, name, accounts }) =>
          accounts.map((account) => (
            <Plan
              key={`${provider} ${account.id}`}
              icon={
                <ProviderLogo
                  provider={provider}
                  name={name}
                  className="size-5"
                />
              }
              name={name}
              // One that is alone needs no name to tell it by, but Claude Code's is named in the lists too.
              beside={
                accounts.length === 1 && provider !== "claude-code"
                  ? undefined
                  : account.name
              }
            >
              <Windows usage={account.usage} now={now} />
            </Plan>
          )),
        )}
        {paid ? (
          <Plan icon={<KeyRoundIcon className="size-4.5" />} name="Paid keys">
            <Spent
              name="Today"
              spent={spending.today}
              limit={spending.dayLimit}
            />
            <Spent
              name="This month"
              spent={spending.month}
              limit={spending.monthLimit}
            />
          </Plan>
        ) : null}
      </ul>
    </section>
  );
}

const Plan = ({
  icon,
  name,
  beside,
  children,
}: {
  icon: ReactNode;
  name: string;
  beside?: string | undefined;
  children: ReactNode;
}) => (
  <li className="flex gap-3">
    <span className="flex h-6 w-5 shrink-0 items-center justify-center">
      {icon}
    </span>
    <div className="min-w-0 flex-1">
      <div className="truncate text-[14.5px] leading-6">
        {name}
        {beside === undefined ? null : (
          <span className="ml-2 text-[13px] text-muted-foreground">
            {beside}
          </span>
        )}
      </div>
      <dl>{children}</dl>
    </div>
  </li>
);

function Windows({ usage, now }: { usage: SubscriptionUsage; now: number }) {
  const known = usage.windows.filter(
    ({ usedPercent }) => usedPercent !== undefined,
  );
  if (usage.out !== undefined)
    return (
      <Fact
        name="At its limit"
        aside={`until ${resetTime(usage.out.until, now)}`}
        level={3}
      />
    );
  if (known.length === 0) return <Fact name="Not known yet" level={0} />;
  return known.map(({ hours, usedPercent = 0, resetsAt }) => (
    <Fact
      key={hours}
      name={hours === 168 ? "Week" : windowName(hours)}
      aside={
        resetsAt === undefined
          ? undefined
          : `starts over ${resetTime(resetsAt, now)}`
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
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-6 items-baseline gap-x-3 text-[13.5px] tabular-nums">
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
