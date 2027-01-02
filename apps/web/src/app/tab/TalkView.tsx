// A conversation in one of the window's places: at the left, or beside the one there.
import type { ReactNode } from "react";
import { Chat } from "@/features/conversation/chat/Chat.tsx";
import { StartContext } from "@/features/conversation/chat/composer/StartContext.tsx";
import { usedSide } from "@/state/window/used-side.ts";
import {
  ComposerContext,
  ComposerControls,
  DraftTitle,
} from "./conversation-parts.tsx";
import type { Conversation } from "./talk.ts";

export function TalkView({
  conversation,
  beside = false,
  controls,
}: {
  conversation: Conversation;
  beside?: boolean;
  controls: ReactNode;
}) {
  const { workspace, isNew, draftSection } = conversation;
  const used = usedSide.use() === (beside ? "right" : "left");
  return (
    <Chat
      conversation={conversation}
      controls={controls}
      beside={beside}
      commands={used}
      onOpen={conversation.openMade}
      composerStart={
        <ComposerContext
          conversation={conversation}
          id={conversation.conversationId}
        />
      }
      composerControls={
        <ComposerControls
          conversation={conversation}
          id={conversation.conversationId}
        />
      }
      {...(isNew
        ? {
            draft: {
              title: <DraftTitle conversation={conversation} beside={beside} />,
              context: (
                <StartContext
                  workspace={workspace}
                  sectionId={draftSection}
                  onSection={conversation.moveDraft}
                />
              ),
              projectId: workspace?.sections.find(
                (item) => item.id === draftSection,
              )?.projectId,
              start: async (text, images) => {
                const result = await conversation.start(
                  draftSection,
                  text,
                  images,
                );
                if ("error" in result) return result.error;
                conversation.hasBegun(result.id);
                return undefined;
              },
            },
          }
        : {})}
    />
  );
}
