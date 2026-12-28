// How much of each subscription is used: the plan's own share where the provider says it, and the tokens Workstation
// spent, which leave out other apps on the same plan.

import { Section, SettingsGroup } from "@workstation/ui";
import { useEffect } from "react";
import { readSubscriptions, useSubscriptions } from "@/state/core/machine.ts";
import { useOnClaudeCode } from "@/state/settings/mode.ts";
import { ClaudePlans, useClaudePlans } from "./ClaudePlans.tsx";
import { SubscriptionShare } from "./SubscriptionShare.tsx";

export function Subscriptions() {
  const items = useSubscriptions();
  // The status bar keeps them too, so what is there may be a minute old.
  useEffect(() => void readSubscriptions(), []);
  const onClaudeCode = useOnClaudeCode();
  const { plans, reload } = useClaudePlans(onClaudeCode);
  if (items.length === 0) return null;
  return (
    <Section
      title="Your subscriptions"
      info={`The share used is the provider's own number, for every app on the plan, and appears once it has answered. Tokens are what Workstation spent.${onClaudeCode ? "" : " When one runs out, work moves to another signed-in subscription until it resets; Preferences, Models & providers says from what share new work already moves."}`}
    >
      <SettingsGroup>
        {items.map((item) =>
          item.provider === "claude-code" && plans.length > 1 ? (
            <ClaudePlans key={item.provider} plans={plans} reload={reload} />
          ) : (
            <div key={item.provider} className="px-4 py-3">
              <SubscriptionShare item={item} detailed />
            </div>
          ),
        )}
      </SettingsGroup>
    </Section>
  );
}
