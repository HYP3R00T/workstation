// Tells the owner when a conversation that is not on screen asks something, fails or finishes, and what it says.
import type { Workspace } from "@workstation/protocol";
import { useMemo } from "react";
import { useNotifications } from "@/state/notifications.ts";
import { useShell } from "@/state/shell.ts";

export function ConversationNews({
  workspace,
  main,
  side,
  studioChat,
  onOpen,
}: {
  workspace: Workspace | undefined;
  main: number | undefined;
  side: number | undefined;
  /** The open studio has the main conversation beside it. */
  studioChat: boolean;
  /** Shows a conversation, from whatever page is open. */
  onOpen: (id: number) => void;
}) {
  const { activity, preferencesTab } = useShell();
  const isChat = activity === "conversations";
  const shown = useMemo(
    () =>
      preferencesTab !== undefined
        ? []
        : isChat
          ? [main, side]
          : activity === "studios" && studioChat
            ? [main]
            : [],
    [preferencesTab, isChat, activity, studioChat, main, side],
  );
  useNotifications(workspace, shown, onOpen);
  return null;
}
