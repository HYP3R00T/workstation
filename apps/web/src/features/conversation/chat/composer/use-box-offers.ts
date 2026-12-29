// What a conversation's message box offers: the skills of `$`, the agents of `#` and the folder of `@`.

import type { useConversation } from "@/features/conversation/chat/use-conversation.ts";
import { call } from "@/lib/api.ts";
import { useActiveAgent, useAgents } from "@/state/conversations/agents.ts";
import { useSkills } from "@/state/conversations/skills.ts";
import { placeOf } from "@/state/workspace/workspace.ts";

export function useBoxOffers(
  conversation: Pick<
    ReturnType<typeof useConversation>,
    "workspace" | "conversationId" | "providers"
  >,
  /** Whether this is the main conversation, or its place in a studio. */
  main: boolean,
  /** A conversation not started yet, and the project it will go in. */
  draft?: { projectId?: string | undefined },
) {
  const { workspace, conversationId } = conversation;
  const place = placeOf(workspace, conversationId);
  const on = main || draft !== undefined;
  const skills = useSkills(
    on,
    draft === undefined ? place.project?.id : draft.projectId,
  );
  // The one this conversation has become, too.
  const agentName = place.conversation?.agent;
  const agents = useAgents(
    on,
    draft !== undefined
      ? { project: draft.projectId }
      : { conversation: conversationId },
    workspace,
  );
  const activeAgent = useActiveAgent(
    draft === undefined ? conversationId : undefined,
    agentName,
    workspace,
  );
  const switchAgent = async (name: string | null) =>
    conversationId === undefined
      ? undefined
      : call("PUT", `/api/conversations/${conversationId}/agent`, {
          agent: name,
        });
  const pathScope = !on
    ? undefined
    : draft !== undefined
      ? draft.projectId && `project=${draft.projectId}`
      : conversationId && `conversation=${conversationId}`;
  return {
    skills,
    agents,
    agentName,
    activeAgent,
    switchAgent,
    pathScope: pathScope || undefined,
    /** Its model does not see pictures. */
    blind:
      (place.conversation ?? conversation.providers)?.controls?.images ===
      false,
  };
}
