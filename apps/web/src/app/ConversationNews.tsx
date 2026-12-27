// Tells the owner when a conversation that is not on screen asks something, fails or finishes, and what it says, and
// keeps which ones finished unseen.
import type { Workspace } from "@workstation/protocol";
import { useMemo } from "react";
import { useNotifications } from "@/state/notifications.ts";
import { useUnread } from "@/state/run-state.ts";
import { useShell } from "@/state/shell.ts";
import { onScreen } from "@/state/tab-moves.ts";
import { openConversation, useSpace } from "@/state/tabs.ts";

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
