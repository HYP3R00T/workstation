// The list beside what is in view: the projects beside a conversation, or the parts of a page that has some.

import type { PreferenceTab } from "@workstation/protocol/settings";
import type { Conversation } from "@/app/tab/talk.ts";
import { ConversationsPanel } from "@/features/conversation/conversation-list/ConversationsPanel.tsx";
import { ActivityList } from "@/features/pages/activity/ActivityList.tsx";
import { InboxList } from "@/features/pages/inbox/InboxList.tsx";
import { PreferencesNav } from "@/features/settings/preferences/PreferencesNav.tsx";
import { GalleryNav } from "@/features/window/gallery/GalleryNav.tsx";
import { openProjectSettings } from "@/state/window/project-settings.ts";
import { type Activity, useShell } from "@/state/window/shell.ts";
import { itemOn, leftOf } from "@/state/window/tab-moves.ts";
import { useSpace } from "@/state/window/tabs.ts";

/** The pages that are one page, without a list. */
const ALONE: ReadonlySet<Activity> = new Set<Activity>([
  "home",
  "studios",
  "artifacts",
  "schedules",
  "usage",
]);
export const hasList = (activity: Activity): boolean => !ALONE.has(activity);

export function ListColumn({
  activity,
  tab,
  conversation: { workspace, status },
}: {
  activity: Activity;
  tab: PreferenceTab;
  conversation: Conversation;
}) {
  const shell = useShell();
  const space = useSpace()?.space;
  const back = () => {
    if (shell.narrow) shell.list.toggle(false);
  };
  switch (activity) {
    case "conversations": {
      const on = space?.right === true ? itemOn(space) : undefined;
      const shown =
        space === undefined || space.page !== undefined
          ? undefined
          : on?.type === "conversation"
            ? on
            : leftOf(space);
      return (
        <ConversationsPanel
          workspace={workspace}
          selectedId={shown?.type === "conversation" ? shown.of : undefined}
        />
      );
    }
    case "inbox":
      return <InboxList workspace={workspace} onChoose={back} />;
    case "activity":
      return <ActivityList workspace={workspace} onChoose={back} />;
    case "gallery":
      return <GalleryNav onChoose={back} />;
    case "preferences":
      return (
        <PreferencesNav
          coordinator={workspace?.profile}
          tab={tab}
          status={status}
          projects={workspace?.projects ?? []}
          onTab={(next) => {
            shell.openPreferences(next);
            back();
          }}
          onProject={(id) => {
            openProjectSettings(id);
            back();
          }}
          onClose={shell.closePreferences}
        />
      );
    default:
      return null;
  }
}
