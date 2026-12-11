// The panel's Context tab: how full the conversation's context is, where it goes item by item, and what it has spent.
// Read-only; the switches for it (summarizing, thresholds, tools, skills) are in the setup sidebar.
import type {
  ConversationSetup,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { useEffect, useState } from "react";
import { ContextSection } from "@/features/setup/ContextSection.tsx";

const money = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
const count = new Intl.NumberFormat();

export function ContextTab({
  conversationId,
  workspace,
  usage,
}: {
  conversationId: number;
  workspace: Workspace | undefined;
  usage: UsageSummary | undefined;
}) {
  const [setup, setSetup] = useState<ConversationSetup>();
  const info = workspace?.conversations.find(
    (item) => item.id === conversationId,
  );
  const busy = info?.busy ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: busy is the reason to read again
  useEffect(() => {
    let current = true;
    void fetch(`/api/conversations/${conversationId}/setup`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ConversationSetup | undefined) => {
        if (current && body !== undefined) setSetup(body);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [conversationId, busy]);
  if (setup === undefined) return null;
  return (
    <div className="-mx-3 flex flex-col gap-1 text-sm">
      <ContextSection setup={setup} view="breakdown" />
      <div className="flex flex-col gap-3 px-3 pt-2">
        {usage === undefined ? null : (
          <section>
            <h3 className="text-xs font-semibold text-foreground/80">Spent</h3>
            <p>
              {count.format(usage.total.totalTokens)} tokens ·{" "}
              {money.format(usage.total.cost)}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
