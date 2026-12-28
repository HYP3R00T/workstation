// The setup of the conversation in the main area: what it has spent, how full its context is and where that goes, and
// the instructions it gets. What it can use is a panel of its own (features/settings/connections/UsesPanel.tsx). The design note is
// docs/designs/agents.md

import type { Project, UsageSummary, Workspace } from "@workstation/protocol";
import { UsageChip } from "@/features/conversation/chat/UsageChip.tsx";
import { ContextTab } from "./ContextTab.tsx";
import { FinalPromptButton } from "./FinalPrompt.tsx";

/** What the main area shows: a conversation, or a new one in a project (or none) that is not sent yet. */
export type SetupTarget =
  | { kind: "conversation"; id: number; busy: boolean }
  | { kind: "draft"; project: Project | undefined };

export function SetupPanel({
  target,
  workspace,
  usage,
}: {
  target: SetupTarget;
  workspace: Workspace | undefined;
  /** What the conversation has spent, for the header. */
  usage?: UsageSummary | undefined;
}) {
  const id = target.kind === "conversation" ? target.id : undefined;
  return (
    <div className="flex flex-col gap-5 px-3 pt-3 pb-6 text-sm">
      {usage === undefined && id === undefined ? null : (
        <header className="flex h-7 items-center justify-between gap-2 px-1">
          {usage === undefined ? <span /> : <UsageChip usage={usage} />}
          {id === undefined ? null : <FinalPromptButton id={id} />}
        </header>
      )}
      {id === undefined ? null : (
        <ContextTab conversationId={id} workspace={workspace} usage={usage} />
      )}
    </div>
  );
}
