// The panel's Context tab: how full the conversation's context is, where it goes item by item, and what it has spent.
// Information first; the one thing it sets is when older messages are summarized, here beside the bar it acts on. The
// switches for tools, skills, agents and instructions are in the setup sidebar.
import type {
  ConversationSetup,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { useEffect, useState } from "react";
import { ExtraRow } from "@/features/setup/ContextBreakdown.tsx";
import { ContextSection } from "@/features/setup/ContextSection.tsx";

const money = new Intl.NumberFormat(undefined, {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});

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
    <ContextSection
      setup={setup}
      view="breakdown"
      sectionId="panel-context"
      extra={
        usage === undefined ? null : (
          <ExtraRow
            label="Spent"
            tokens={usage.total.totalTokens}
            value={money.format(usage.total.cost)}
          />
        )
      }
    />
  );
}
