// The right side of the window for each area.

import type { PreferenceTab } from "@workstation/protocol/settings";
import { ActivityList } from "@/features/activity/ActivityList.tsx";
import { ConversationsPanel } from "@/features/conversations/ConversationsPanel.tsx";
import { GalleryNav } from "@/features/gallery/GalleryNav.tsx";
import { InboxList } from "@/features/inbox/InboxList.tsx";
import { MachinesPanel } from "@/features/machines/MachinesPanel.tsx";
import { PreferencesNav } from "@/features/preferences/PreferencesNav.tsx";
import {
  closeProjectSettings,
  openProjectSettings,
} from "@/features/projects/open.ts";
import {
  closeProjectPage,
  useProjectPage,
} from "@/features/projects/project-page.ts";
import type { SetupTarget } from "@/features/setup/SetupPanel.tsx";
import { StudiosList } from "@/features/studios/StudiosList.tsx";
import type { Conversation } from "./App.tsx";
import { type Activity, useShell } from "./shell-context.ts";

export function Secondary({
  activity,
  tab,
  conversation,
}: {
  activity: Activity;
  tab: PreferenceTab;
  conversation: Conversation;
}) {
  const shell = useShell();
  const board = useProjectPage();
  const closeDrawer = () => {
    if (shell.narrow) shell.close("secondary");
  };
  switch (activity) {
    case "machines":
      return (
        <MachinesPanel
          status={conversation.status}
          onShowBrowsers={() => shell.openPreferences("advanced")}
        />
      );
    case "conversations":
      return (
        <ConversationsPanel
          workspace={conversation.workspace}
          selectedId={conversation.selected}
          showing={shell.preferencesTab === undefined && board === undefined}
          onSelect={(id) => {
            closeProjectPage();
            conversation.select(id);
            shell.closePreferences();
            closeDrawer();
          }}
          onNew={(sectionId) => {
            closeProjectPage();
            conversation.startDraft(sectionId);
            shell.closePreferences();
            closeDrawer();
          }}
        />
      );
    case "inbox":
      return <InboxList workspace={conversation.workspace} />;
    case "activity":
      return <ActivityList workspace={conversation.workspace} />;
    case "studios":
      return <StudiosList />;
    case "schedules":
    case "home":
    case "usage":
      return undefined;
    case "gallery":
      return <GalleryNav onChoose={closeDrawer} />;
    case "preferences":
      return (
        <PreferencesNav
          coordinator={conversation.workspace?.profile}
          tab={tab}
          projects={conversation.workspace?.projects ?? []}
          onTab={(next) => {
            closeProjectSettings();
            shell.openPreferences(next);
            closeDrawer();
          }}
          onProject={(id) => {
            openProjectSettings(id);
            closeDrawer();
          }}
          onClose={() => {
            shell.closePreferences();
            closeDrawer();
          }}
        />
      );
  }
}

/** What the setup sidebar shows: the open conversation, or the tools a new one will start with. */
export function setupTarget(conversation: Conversation): SetupTarget {
  const workspace = conversation.workspace;
  const id = conversation.conversationId;
  if (id !== undefined)
    return {
      kind: "conversation",
      id,
      busy:
        workspace?.conversations.find((item) => item.id === id)?.busy ?? false,
    };
  const section = workspace?.sections.find(
    (item) => item.id === conversation.draftSection,
  );
  return {
    kind: "draft",
    project: workspace?.projects.find((item) => item.id === section?.projectId),
  };
}
