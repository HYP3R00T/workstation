// The preferences area in the main pane.

import type { Conversation } from "@/app/tab/talk.ts";
import { PreferencesPage } from "@/features/settings/preferences/PreferencesPage.tsx";
import { ProjectSettings } from "@/features/settings/project/ProjectSettings.tsx";
import { useProjectSettingsTarget } from "@/state/window/project-settings.ts";
import { useShell } from "@/state/window/shell.ts";

export function Preferences({
  tab,
  conversation,
}: {
  tab: NonNullable<ReturnType<typeof useShell>["preferencesTab"]>;
  conversation: Conversation;
}) {
  const shell = useShell();
  const projectId = useProjectSettingsTarget();
  if (projectId !== undefined)
    return (
      <ProjectSettings
        projectId={projectId}
        workspace={conversation.workspace}
        providers={conversation.providers}
      />
    );
  return (
    <PreferencesPage
      tab={tab}
      onTab={shell.openPreferences}
      providers={conversation.providers}
      coordinator={conversation.workspace?.profile}
      workspace={conversation.workspace}
    />
  );
}
