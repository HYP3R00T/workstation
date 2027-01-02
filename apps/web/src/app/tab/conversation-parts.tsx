// What stands around a conversation wherever it is drawn: its title before it has begun, and its model.

import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { quickPickChoices } from "@/app/commands.ts";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { ModelControl } from "@/features/agent/models/ModelControl.tsx";
import {
  type QuickPick,
  QuickPicks,
  quickPickItems,
} from "@/features/agent/models/QuickPicks.tsx";
import {
  settingOf,
  settingOfNew,
} from "@/features/agent/models/ThinkingPicker.tsx";
import { ContextMeter } from "@/features/conversation/context/ContextMeter.tsx";
import { createStore } from "@/lib/store.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { placeOf } from "@/state/workspace/workspace.ts";
import type { Conversation } from "./talk.ts";

/** A new conversation's title: "New conversation", in its project when it has one. */
export function DraftTitle({
  conversation: { workspace, draftSection },
  beside,
}: {
  conversation: Conversation;
  /** It stands beside its project's Lead. */
  beside: boolean;
}) {
  const section = workspace?.sections.find((item) => item.id === draftSection);
  const project = workspace?.projects.find(
    (item) => item.id === section?.projectId,
  );
  return (
    <span className="flex items-center gap-2">
      {project === undefined || beside ? null : (
        <>
          <ProjectIcon
            icon={project.icon}
            color={project.color}
            project={project.id}
          />
          <span className="text-muted-foreground">{project.name}</span>
          <span className="text-muted-foreground/60">/</span>
        </>
      )}
      New conversation
    </span>
  );
}

/** Where a new terminal starts: the open conversation's worker checkout or project folder, else home. */
export function terminalFolder(
  workspace: Workspace | undefined,
  id: number | undefined,
): string | undefined {
  const info = workspace?.conversations.find((item) => item.id === id);
  if (info?.checkout !== undefined) return info.checkout.path;
  return placeOf(workspace, id).project?.folders[0];
}

type Shown = Pick<Conversation, "workspace" | "providers" | "draftSection">;

/** The model and level shown: a conversation's own, or those a new one would start with. */
const shownSetting = (
  { workspace, providers, draftSection }: Shown,
  info: ConversationInfo | undefined,
) =>
  info === undefined
    ? settingOfNew(providers, workspace, draftSection)
    : settingOf(providers, info);

/** The model control for one conversation, or for the defaults of a new one when `id` is undefined. */
export function ComposerControls({
  conversation,
  id,
}: {
  conversation: Shown;
  id: number | undefined;
}) {
  const info = conversation.workspace?.conversations.find(
    (item) => item.id === id,
  );
  return (
    <ModelControl
      state={shownSetting(conversation, info)}
      conversation={info?.id}
    />
  );
}

/** How full a conversation's context is. */
export function ComposerContext({
  conversation: { workspace, live },
  id,
}: {
  conversation: Pick<Conversation, "workspace" | "live">;
  id: number | undefined;
}) {
  const info = workspace?.conversations.find((item) => item.id === id);
  return info === undefined ? null : (
    <ContextMeter
      conversationId={info.id}
      busy={live.busy}
      usage={live.usage}
    />
  );
}

/** The list of models or thinking levels asked for by a key or from the palette. */
export const quickPick = createStore<QuickPick | undefined>(undefined);

/** Drawn for the conversation last used. */
export function ModelQuickPicks({
  conversation,
}: {
  conversation: Conversation;
}) {
  const info = conversation.workspace?.conversations.find(
    (item) => item.id === conversation.conversationId,
  );
  const preferences = usePreferences();
  const state = shownSetting(conversation, info);
  quickPickChoices.current = (kind) =>
    quickPickItems(
      kind,
      state,
      (preferences.value("models.enabled") as string[]) ?? [],
      info?.id,
    );
  return (
    <QuickPicks
      open={quickPick.use()}
      onClose={() => quickPick.set(undefined)}
      state={state}
      conversation={info?.id}
    />
  );
}
