// Tells the owner when a conversation that is not on screen asks something, fails or finishes, and what it says, and
// keeps which ones finished unseen.
import type { Workspace } from "@workstation/protocol";
import { useMemo } from "react";
import { useUnread } from "@/state/conversations/run-state.ts";
import { useNotifications } from "@/state/news/notifications.ts";
import { useShell } from "@/state/window/shell.ts";
import { onScreen } from "@/state/window/tab-moves.ts";
import { openConversation, useSpace } from "@/state/window/tabs.ts";

export function ConversationNews({
  workspace,
}: {
  workspace: Workspace | undefined;
}) {
  const { narrow } = useShell();
  const space = useSpace()?.space;
  const shown = useMemo(
    () => (space === undefined ? [] : onScreen(space, narrow)),
    [space, narrow],
  );
  useUnread(workspace?.conversations, shown);
  useNotifications(workspace, shown, openConversation);
  return null;
}
