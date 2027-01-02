// The plan of each Claude account, for an owner with several, each with a button that asks for it now.
import { Badge, ErrorLine, IconButton } from "@workstation/ui";
import { RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { agoInWords } from "@/lib/ago.ts";
import { request } from "@/lib/api.ts";
import { useNow } from "@/lib/use-now.ts";
import { type ClaudePlan, PLANS_PATH } from "@/state/core/plans.ts";
import { SubscriptionShare } from "./SubscriptionShare.tsx";

export function ClaudePlans({
  plans,
  reload,
}: {
  plans: readonly ClaudePlan[];
  reload: () => void;
}) {
  return plans.map((plan) => (
    <OnePlan key={plan.id} plan={plan} reload={reload} />
  ));
}

function OnePlan({ plan, reload }: { plan: ClaudePlan; reload: () => void }) {
  const now = useNow(60_000);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const check = async () => {
    setAsking(true);
    const answer = await request("POST", PLANS_PATH, { id: plan.id });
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
