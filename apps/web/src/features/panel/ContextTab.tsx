// The panel's Context tab: how full the conversation's context is, where it goes item by item, and what it has spent.
// Information first; the one thing it sets is when older messages are summarized, here beside the bar it acts on. The
// switches for tools, skills, agents and instructions are in the setup sidebar.

import type {
  ConversationSetup,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { ExtraRow } from "@/features/setup/ContextBreakdown.tsx";
import { ContextSection } from "@/features/setup/ContextSection.tsx";
import { useFetched } from "@/lib/use-fetched.ts";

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
  const info = workspace?.conversations.find(
    (item) => item.id === conversationId,
  );
  const busy = info?.busy ?? false;
  const setup = useFetched<ConversationSetup>(
    `/api/conversations/${conversationId}/setup`,
    0,
    busy,
  ).value;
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
