// The card of figures: the last seven days' tokens, and what is left on each subscription.

import { ActivityIcon } from "lucide-react";
import { SubscriptionLeft } from "@/features/usage/SubscriptionLeft.tsx";
import {
  compactTokens,
  useSubscriptions,
  useUsageDays,
} from "@/state/machine.ts";
import { useShell } from "@/state/shell.ts";
import { Card, Quiet } from "./card.tsx";

export function UsageCard() {
  const shell = useShell();
  const days = useUsageDays();
  const subscriptions = useSubscriptions();
  const week = (days ?? [])
    .slice(-7)
    .reduce((sum, day) => sum + (day.tokens ?? 0), 0);
  return (
    <Card icon={<ActivityIcon />} title="Usage">
      {days === undefined ? (
        <Quiet>Reading…</Quiet>
      ) : (
        <button
          type="button"
          onClick={() => shell.selectActivity("usage")}
          className="flex flex-col gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums">
              {compactTokens(week)}
            </span>
            <span className="text-xs text-muted-foreground">
              tokens in the last 7 days
            </span>
          </span>
          {subscriptions.map((item) => (
            <SubscriptionLeft key={item.provider} item={item} />
          ))}
        </button>
      )}
    </Card>
  );
}
