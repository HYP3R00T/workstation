// The conversation beside the main one, on its own stream: its own title bar, message box and toolbox, like the main
// pane. Closing a side chat archives it.
import type { ReactNode } from "react";
import { Chat } from "@/features/chat/Chat.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { Toolbox } from "@/features/panel/Toolbox.tsx";
import { Pane } from "./pane.tsx";
import { openSide } from "./split.ts";

const OUTBOX = "workstation.outbox.side";

export function SidePane({
  id,
  focused,
  onFocus,
  composerControls,
}: {
  id: number;
  focused: boolean;
  onFocus: () => void;
  composerControls: (
    conversation: ReturnType<typeof useConversation>,
  ) => ReactNode;
}) {
  const conversation = useConversation(id, OUTBOX);
  const info = conversation.workspace?.conversations.find(
    (item) => item.id === id,
  );
  // A side chat is a throwaway: closing it archives it.
  const sideChat = info?.sideOf !== undefined;
  return (
    <Pane
      focused={focused}
      onFocus={onFocus}
      onClose={() => {
        openSide(undefined);
        if (sideChat)
          void workspaceApi.updateConversation(id, { archived: true });
      }}
      toolbox={
        <Toolbox
          conversationId={id}
          workspace={conversation.workspace}
          items={conversation.items}
          setup={{ kind: "conversation", id, busy: info?.busy ?? false }}
          usage={conversation.live.usage}
          onSideChat={undefined}
          onFork={undefined}
        />
      }
    >
      <Chat
        conversation={conversation}
        composerControls={composerControls(conversation)}
      />
    </Pane>
  );
}
