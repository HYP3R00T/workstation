// The preferences area in the main pane.

import { PreferencesPage } from "@/features/preferences/PreferencesPage.tsx";
import { ProjectSettings } from "@/features/projects/ProjectSettings.tsx";
import { useProjectSettingsTarget } from "@/state/project-settings.ts";
import { useShell } from "@/state/shell.ts";
import type { Conversation } from "./App.tsx";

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
      onClose={shell.closePreferences}
      providers={conversation.providers}
      status={conversation.status}
      coordinator={conversation.workspace?.profile}
      workspace={conversation.workspace}
    />
  );
}
