// The title bar of a conversation: where it is, its title, the agent it has become and the skills it has loaded.

import type { ActiveAgent, Workspace } from "@workstation/protocol";
import { PageStart } from "@workstation/ui";
import { MessageSquareIcon, SquarePenIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { AgentChips } from "@/features/agent/agents/AgentChips.tsx";
import { CoordinatorFace } from "@/features/conversation/conversation-list/CoordinatorFace.tsx";
import { openProjectPage } from "@/state/window/project-page.ts";
import { placeOf } from "@/state/workspace/workspace.ts";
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
export function DraftHeader({
  title,
  controls,
}: {
  title: ReactNode;
  controls?: ReactNode;
}) {
  return (
    <header className={TITLE_BAR}>
      <PageStart />
      <SquarePenIcon className="size-4 shrink-0 text-muted-foreground" />
      <h1 className="truncate text-sm font-medium">{title}</h1>
      <TitleControls>{controls}</TitleControls>
    </header>
  );
}

export function ChatHeader({
  conversation,
  agent,
  skills,
  onDropAgent,
  controls,
  beside,
}: {
  conversation: Conversation;
  agent: ActiveAgent | undefined;
  skills: ComponentProps<typeof AgentChips>["skills"];
  onDropAgent: () => void;
  controls: ReactNode;
  /** It stands beside its project's Lead: only its own title shows. */
  beside: boolean;
}) {
  const place = placeOf(conversation.workspace, conversation.conversationId);
  const profile = coordinatorProfile(conversation);
  return (
    // A container, so a narrow bar drops the project's and section's names before the conversation's title.
    <header className={`@container ${TITLE_BAR}`}>
      <PageStart />
      {profile !== undefined && conversation.workspace !== undefined ? (
        <CoordinatorFace workspace={conversation.workspace} />
      ) : place.project !== undefined && !beside ? (
        <span className="flex shrink-0 [&_svg]:size-4">
          <ProjectIcon
            icon={place.project.icon}
            color={place.project.color}
            project={place.project.id}
          />
        </span>
      ) : (
        <MessageSquareIcon className="size-4 shrink-0 text-muted-foreground" />
      )}
      {place.project === undefined || beside ? null : (
        <>
          <button
            type="button"
            onClick={() =>
              place.project !== undefined &&
              openProjectPage(place.project.id, "overview")
            }
            className="truncate rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {place.project.name}
          </button>
          <span className="text-sm text-muted-foreground/60">/</span>
        </>
      )}
      {beside ||
      place.section === undefined ||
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
        {profile?.name ??
          (place.conversation?.coordinatorOf === undefined
            ? place.conversation?.title
            : "Lead") ??
          "Conversation"}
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
      >
        {controls}
      </TitleControls>
    </header>
  );
}
