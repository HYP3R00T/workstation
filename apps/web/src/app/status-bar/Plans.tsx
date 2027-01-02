// In the status bar: how much is used of every plan, by each provider's account nearest full, whatever is on screen. Its
// pop-up has all accounts. Nothing is chosen here: the model menu does that.
import { cn } from "@workstation/ui";
import { Fragment, useEffect } from "react";
import { ProviderLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { resetTime, windowName } from "@/features/pages/activity/usage-text.ts";
import { LEVEL_TEXT, levelOf } from "@/lib/level.ts";
import { useNow } from "@/lib/use-now.ts";
import { fullest, useSubscriptions } from "@/state/core/machine.ts";
import {
  type ClaudePlan,
  checkPlans,
  type ProviderPlans,
  plansByProvider,
  useClaudePlans,
} from "@/state/core/plans.ts";
import { useClaudeHere } from "@/state/settings/programs.ts";
import { useShell } from "@/state/window/shell.ts";
import { Readout } from "./Readout.tsx";

const DAY = 24;
const WEEK = 7 * DAY;

export function Plans() {
  const shell = useShell();
  const { plans } = useClaudePlans(useClaudeHere());
  const providers = plansByProvider(useSubscriptions(), plans);
  if (providers.length === 0) return null;
  return (
    <Readout
      title="Plans"
      align="end"
      wide
      className="gap-2.5"
      onClick={() => shell.selectActivity("activity")}
      popup={() => <PlansPopup providers={providers} claude={plans} />}
    >
      Plans
      {providers.map(({ provider, name, accounts }) => {
        const shares = accounts.flatMap(({ usage }) => fullest(usage) ?? []);
        return shares.length === 0 ? null : (
          <span key={provider} className="flex items-center gap-1">
            <ProviderLogo provider={provider} name={name} className="size-3" />
            <Share of={Math.max(...shares)} />
          </span>
        );
      })}
    </Readout>
  );
}

/** A share in the colour of its level. */
const Share = ({ of }: { of: number | undefined }) => (
  <span
    className={cn(
      "transition-colors duration-700",
      of === undefined
        ? "text-muted-foreground"
        : LEVEL_TEXT[levelOf(of)] || "text-foreground",
    )}
  >
    {of === undefined ? "–" : `${Math.min(100, Math.round(of))}%`}
  </span>
);

function PlansPopup({
  providers,
  claude,
}: {
  providers: readonly ProviderPlans[];
  claude: readonly ClaudePlan[];
}) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked once as it opens, not again with each answer
  useEffect(() => void checkPlans(claude), []);
  return (
    <div className="grid grid-cols-[1fr_auto_auto_auto] items-baseline gap-x-4 gap-y-1.5 tabular-nums">
      {providers.map((group, index) => (
        <OneProvider key={group.provider} group={group} first={index === 0} />
      ))}
    </div>
  );
}

function OneProvider({
  group: { provider, name, accounts },
  first,
}: {
  group: ProviderPlans;
  first: boolean;
}) {
  const now = useNow(60_000);
  // A few plans count by other lengths than five hours and a week.
  const known = accounts.flatMap(({ usage }) =>
    usage.windows.flatMap(({ hours, usedPercent }) =>
      usedPercent === undefined ? [] : [hours],
    ),
  );
  const short = known.find((hours) => hours < DAY) ?? 5;
  const long = Math.max(0, ...known.filter((hours) => hours >= DAY)) || WEEK;
  const longName = long === WEEK ? "Week" : windowName(long);
  const head = cn("text-right text-muted-foreground", !first && "pt-2");
  return (
    <>
      <span
        className={cn(
          "flex min-w-0 items-center gap-2 font-medium",
          !first && "pt-2",
        )}
      >
        <ProviderLogo provider={provider} name={name} className="size-3.5" />
        <span className="truncate">{name}</span>
      </span>
      <span className={head}>{windowName(short)}</span>
      <span className={head}>{longName}</span>
      <span className={head}>{longName} resets</span>
      {accounts.map(({ id, name: account, usage }) => {
        const of = (length: number) =>
          usage.windows.find(({ hours }) => hours === length);
        const resetsAt = usage.out?.until ?? of(long)?.resetsAt;
        return (
          <Fragment key={id}>
            <span className="truncate pl-5.5">{account}</span>
            {usage.out === undefined ? (
              <>
                <span className="text-right">
                  <Share of={of(short)?.usedPercent} />
                </span>
                <span className="text-right">
                  <Share of={of(long)?.usedPercent} />
                </span>
              </>
            ) : (
              <span className={cn("col-span-2 text-right", LEVEL_TEXT[3])}>
                At its limit
              </span>
            )}
            <span className="text-right text-muted-foreground">
              {resetsAt === undefined ? "–" : resetTime(resetsAt, now)}
            </span>
          </Fragment>
        );
      })}
    </>
  );
}
