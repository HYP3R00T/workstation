// What is left of each subscription: the plan's own share where the provider says it, and the tokens Workstation spent,
// which leave out other apps on the same plan.
import { Section, SettingsGroup } from "@workstation/ui";
import { useSubscriptions } from "@/state/machine.ts";
import { useOnClaudeCode } from "@/state/mode.ts";
import { SubscriptionLeft } from "./SubscriptionLeft.tsx";

export function Subscriptions() {
  const items = useSubscriptions();
  const onClaudeCode = useOnClaudeCode();
  if (items.length === 0) return null;
  return (
    <Section
      title="Left on your subscriptions"
      info={`What is left is the provider's own number, for every app on the plan, and appears once it has answered. Tokens are what Workstation spent.${onClaudeCode ? "" : " When one runs out, work moves to another signed-in subscription until it resets; Preferences, Models & providers says from what share new work already moves."}`}
    >
      <SettingsGroup>
        {items.map((item) => (
          <div key={item.provider} className="px-4 py-3">
            <SubscriptionLeft item={item} detailed />
          </div>
        ))}
      </SettingsGroup>
    </Section>
  );
}
