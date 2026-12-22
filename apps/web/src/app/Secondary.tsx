// The right side of the window for each area.

import type { PreferenceTab } from "@workstation/protocol/settings";
import { useEffect, useRef } from "react";
import { ActivityList } from "@/features/activity/ActivityList.tsx";
import { ConversationsPanel } from "@/features/conversations/ConversationsPanel.tsx";
import { GalleryNav } from "@/features/gallery/GalleryNav.tsx";
import { InboxList } from "@/features/inbox/InboxList.tsx";
import { PreferencesNav } from "@/features/preferences/PreferencesNav.tsx";
import type { SetupTarget } from "@/features/setup/SetupPanel.tsx";
import { useStudios } from "@/features/studios/runtime.ts";
import { StudiosList } from "@/features/studios/StudiosList.tsx";
import { closeProjectPage, useProjectPage } from "@/state/project-page.ts";
import { openProjectSettings } from "@/state/project-settings.ts";
import { type Activity, useShell } from "@/state/shell.ts";
import type { Conversation } from "./App.tsx";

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
  // On a narrow window the list gives way to what was opened from it, the page already open included.
  const { view } = useStudios();
  const opened = activity === "studios" ? view : board;
  const before = useRef(opened);
  useEffect(() => {
    if (before.current === opened) return;
    before.current = opened;
    if (opened !== undefined && shell.narrow) shell.close("secondary");
  }, [opened, shell]);
  switch (activity) {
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
      return (
        <InboxList workspace={conversation.workspace} onChoose={closeDrawer} />
      );
    case "activity":
      return (
        <ActivityList
          workspace={conversation.workspace}
          onChoose={closeDrawer}
        />
      );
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
