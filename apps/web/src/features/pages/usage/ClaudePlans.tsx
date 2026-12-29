// The plan of each Claude account, for an owner with several. The one in use is told with every answer; another one only
// when its button is pressed or the menu of the status bar opens, so nothing is asked in the background.
import type { ClaudeAccountsUsage } from "@workstation/protocol";
import { Badge, ErrorLine, IconButton } from "@workstation/ui";
import { RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { agoInWords } from "@/lib/ago.ts";
import { request } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { useNow } from "@/lib/use-now.ts";
import { readSubscriptions, useSubscriptions } from "@/state/core/machine.ts";
import { SubscriptionShare } from "./SubscriptionShare.tsx";

const PATH = "/api/claude-code/usage";

type Plan = ClaudeAccountsUsage["accounts"][number];

/** Read whenever the subscriptions are, so this page and the status bar say the same. */
export function useClaudePlans(on: boolean) {
  const subscriptions = useSubscriptions();
  const { value } = useFetched<ClaudeAccountsUsage>(
    on ? PATH : undefined,
    0,
    subscriptions,
  );
  return {
    plans: value?.accounts ?? [],
    reload: () => void readSubscriptions(),
  };
}

/** What was said of a plan this lately is not asked again. */
const FRESH = 5 * 60_000;

/** Asks for what is used of the plans nobody spoke of lately, one after the other: each starts Claude Code. */
export async function checkPlans(plans: readonly Plan[]): Promise<void> {
  for (const { id, usage } of plans)
    if (Date.now() - (usage.checkedAt ?? 0) > FRESH) {
      await request("POST", PATH, { id });
      await readSubscriptions();
    }
}

export function ClaudePlans({
  plans,
  reload,
}: {
  plans: readonly Plan[];
  reload: () => void;
}) {
  return plans.map((plan) => (
    <OnePlan key={plan.id} plan={plan} reload={reload} />
  ));
}

function OnePlan({ plan, reload }: { plan: Plan; reload: () => void }) {
  const now = useNow(60_000);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const check = async () => {
    setAsking(true);
    const answer = await request("POST", PATH, { id: plan.id });
    setAsking(false);
    setError(answer.ok ? undefined : answer.problem);
    reload();
  };
  const { checkedAt } = plan.usage;
  return (
    <div className="flex flex-col gap-1.5 px-4 py-3">
      <SubscriptionShare item={plan.usage} detailed unknown="" />
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {plan.inUse ? <Badge variant="secondary">In use</Badge> : null}
        <span>
          {asking
            ? "Checking…"
            : checkedAt === undefined
              ? "Not checked yet"
              : `Checked ${agoInWords(checkedAt, now)}`}
        </span>
        <IconButton
          label="Check now"
          disabled={asking}
          onClick={() => void check()}
        >
          <RefreshCwIcon />
        </IconButton>
        <ErrorLine>{error}</ErrorLine>
      </div>
    </div>
  );
}
