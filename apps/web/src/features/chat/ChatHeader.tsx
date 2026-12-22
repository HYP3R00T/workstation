// The title bar of a conversation: where it is, its title, the agent it has become and the skills it has loaded.

import type { ActiveAgent, Workspace } from "@workstation/protocol";
import { Hint } from "@workstation/ui";
import { MessageSquareIcon, SquarePenIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { AgentChips } from "@/features/agents/AgentChips.tsx";
import { ProjectIcon } from "@/features/conversations/ProjectIcon.tsx";
import { placeOf } from "@/features/conversations/workspace.ts";
import { Avatar } from "@/features/coordinator/Avatar.tsx";
import { openProjectPage } from "@/features/projects/project-page.ts";
import { TitleControls } from "./TitleControls.tsx";
import type { useConversation } from "./use-conversation.ts";

type Conversation = ReturnType<typeof useConversation>;

function sectionCount(workspace: Workspace | undefined, projectId: string) {
  return (
    workspace?.sections.filter((section) => section.projectId === projectId)
      .length ?? 0
  );
}

/** Athena's own conversation is titled with her name and face. */
export function coordinatorProfile({
  conversationId,
  workspace,
}: Conversation): Workspace["profile"] | undefined {
  return conversationId !== undefined &&
    workspace?.coordinator === conversationId
    ? workspace.profile
    : undefined;
}

/** Every page's title bar: one height, a line under it, its icon and title, and its controls at the right end. */
const TITLE_BAR = "flex h-11 shrink-0 items-center gap-2 px-4";

/** The title bar of a conversation not started yet. */
export function DraftHeader({ title }: { title: ReactNode }) {
  return (
    <header className={TITLE_BAR}>
      <SquarePenIcon className="size-4 shrink-0 text-muted-foreground" />
      <h1 className="truncate text-sm font-medium">{title}</h1>
    </header>
  );
}

export function ChatHeader({
  conversation,
  agent,
  skills,
  onDropAgent,
  canOpen,
}: {
  conversation: Conversation;
  agent: ActiveAgent | undefined;
  skills: ComponentProps<typeof AgentChips>["skills"];
  onDropAgent: () => void;
  /** The project's name opens its overview; not where the conversation is only a part of the view. */
  canOpen: boolean;
}) {
  const place = placeOf(conversation.workspace, conversation.conversationId);
  const profile = coordinatorProfile(conversation);
  return (
    // A container, so a narrow bar drops the project's and section's names before the conversation's title.
    <header className={`@container ${TITLE_BAR}`}>
      {profile !== undefined ? (
        <Avatar
          avatar={profile.avatar}
          color={profile.color}
          className="size-5 shrink-0"
        />
      ) : place.project !== undefined ? (
        <span className="flex shrink-0 [&_svg]:size-4">
          <ProjectIcon icon={place.project.icon} color={place.project.color} />
        </span>
      ) : (
        <MessageSquareIcon className="size-4 shrink-0 text-muted-foreground" />
      )}
      {place.project === undefined ? null : (
        <>
          {!canOpen ? (
            <span className="truncate text-sm text-muted-foreground">
              {place.project.name}
            </span>
          ) : (
            <Hint
              label="Open the project's overview"
              render={
                <button
                  type="button"
                  onClick={() =>
                    place.project !== undefined &&
                    openProjectPage(place.project.id, "overview")
                  }
                  className="truncate rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                />
              }
            >
              {place.project.name}
            </Hint>
          )}
          <span className="text-sm text-muted-foreground/60">/</span>
        </>
      )}
      {place.section === undefined ||
      (place.project !== undefined &&
        sectionCount(conversation.workspace, place.project.id) < 2) ? null : (
        <>
          <span className="hidden truncate text-sm text-muted-foreground @2xl:inline">
            {place.section.name}
          </span>
          <span className="hidden text-sm text-muted-foreground/60 @2xl:inline">
            /
          </span>
        </>
      )}
      <h1 className="truncate text-sm font-medium">
        {profile?.name ?? place.conversation?.title ?? "Conversation"}
      </h1>
      <AgentChips agent={agent} skills={skills} onDrop={onDropAgent} />
      <TitleControls
        move={
          place.section === undefined &&
          profile === undefined &&
          place.conversation?.sideOf === undefined &&
          conversation.workspace !== undefined &&
          conversation.conversationId !== undefined
            ? {
                workspace: conversation.workspace,
                conversationId: conversation.conversationId,
              }
            : undefined
        }
      />
    </header>
  );
}
