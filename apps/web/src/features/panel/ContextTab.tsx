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
import { call } from "@/lib/api.ts";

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
  // Bumped after a change, to read the conversation's setup again.
  const [again, setAgain] = useState(0);
  const info = workspace?.conversations.find(
    (item) => item.id === conversationId,
  );
  const busy = info?.busy ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: busy and again are the reasons to read again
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
  }, [conversationId, busy, again]);
  if (setup === undefined) return null;
  return (
    <ContextSection
      setup={setup}
      view="breakdown"
      sectionId="panel-context"
      autoCompaction={info?.autoCompaction}
      onAutoCompaction={(value) =>
        void call("PUT", `/api/conversations/${conversationId}/run`, {
          autoCompaction: value,
        }).then(() => setAgain((count) => count + 1))
      }
      compaction={info?.compaction}
      onCompaction={(change) =>
        void call("PUT", `/api/conversations/${conversationId}/run`, {
          compaction: change,
        }).then(() => setAgain((count) => count + 1))
      }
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
