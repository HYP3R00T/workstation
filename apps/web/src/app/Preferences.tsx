// The preferences area in the main pane.

import { PreferencesPage } from "@/features/preferences/PreferencesPage.tsx";
import {
  closeProjectSettings,
  useProjectSettingsTarget,
} from "@/features/projects/open.ts";
import { ProjectSettings } from "@/features/projects/ProjectSettings.tsx";
import { closeProjectPage } from "@/features/projects/project-page.ts";
import type { Conversation } from "./App.tsx";
import { useShell } from "./shell-context.ts";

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
        onNew={(sectionId) => {
          closeProjectSettings();
          shell.closePreferences();
          closeProjectPage();
          conversation.startDraft(sectionId);
        }}
      />
    );
  return (
    <PreferencesPage
      tab={tab}
      onTab={(next) => {
        closeProjectSettings();
        shell.openPreferences(next);
      }}
      onClose={shell.closePreferences}
      providers={conversation.providers}
      status={conversation.status}
      coordinator={conversation.workspace?.profile}
      workspace={conversation.workspace}
    />
  );
}
