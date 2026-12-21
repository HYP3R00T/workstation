import { Hint } from "@workstation/ui";
// A second conversation beside the main one, on its own stream: read one while working in the other. It has its own
// message box and title bar; its button makes it the main conversation, and the close button shuts the pane.
import {
  MessageSquareIcon,
  MessagesSquareIcon,
  PanelLeftIcon,
  PanelRightCloseIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Chat } from "@/features/chat/Chat.tsx";
import { useConversation } from "@/features/chat/use-conversation.ts";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { placeOf, workspaceApi } from "@/features/conversations/workspace.ts";
import { closeTab, openSide } from "./tabs.ts";

const OUTBOX = "workstation.outbox.side";

export function SidePane({
  id,
  onMakeMain,
  composerControls,
}: {
  id: number;
  /** Shows this conversation in the main pane instead. */
  onMakeMain: (id: number) => void;
  composerControls: (
    conversation: ReturnType<typeof useConversation>,
  ) => ReactNode;
}) {
  const conversation = useConversation(id, OUTBOX);
  const workspace = conversation.workspace;
  const info = workspace?.conversations.find((item) => item.id === id);
  const place = placeOf(workspace, id);
  const coordinator = workspace !== undefined && id === workspace.coordinator;
  // A side chat is a throwaway: closing it archives it.
  const side = info?.sideOf !== undefined;
  return (
    <section
      aria-label={`${info?.title ?? "Conversation"}, to the side`}
      className="flex h-full min-w-0 flex-col"
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border/50 pr-2 pl-4">
        <span className="flex shrink-0 text-muted-foreground [&_svg]:size-4">
          {side ? (
            <MessagesSquareIcon />
          ) : place.project !== undefined && !coordinator ? (
            <ProjectIcon
              icon={place.project.icon}
              color={place.project.color}
            />
          ) : (
            <MessageSquareIcon />
          )}
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">
          {coordinator
            ? workspace.profile.name
            : (info?.title ?? "Conversation")}
        </h2>
        <Hint
          label="Show in the main pane"
          render={
            <button
              type="button"
              aria-label="Show in the main pane"
              onClick={() => onMakeMain(id)}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
            />
          }
        >
          <PanelLeftIcon />
        </Hint>
        <Hint
          label={
            side
              ? "Close the side chat (it is archived; restore it from the archive)"
              : "Close the side pane"
          }
          render={
            <button
              type="button"
              aria-label={side ? "Close the side chat" : "Close the side pane"}
              onClick={() => {
                openSide(undefined);
                if (side) {
                  closeTab(id);
                  void workspaceApi.updateConversation(id, { archived: true });
                }
              }}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
            />
          }
        >
          <PanelRightCloseIcon />
        </Hint>
      </header>
      <div className="min-h-0 flex-1">
        <Chat
          conversation={conversation}
          header={false}
          composerControls={composerControls(conversation)}
        />
      </div>
    </section>
  );
}
