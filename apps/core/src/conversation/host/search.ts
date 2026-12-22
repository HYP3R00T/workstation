// Search over what was said in past conversations.
import type { SearchHit } from "../search.ts";
import { projectOf, titleOf } from "../workspace.ts";
import { HostPart } from "./part.ts";

export class ConversationSearch extends HostPart {
  /**
   * Searches what was said in past conversations: every conversation, or one project's (its coordinator, workers and
   * other conversations). The index catches up on what is new first.
   */
  async searchConversations(
    query: string,
    options: { projectId?: string | undefined; limit?: number } = {},
  ): Promise<(SearchHit & { title: string; project?: string })[]> {
    const index = this.env.search;
    if (index === undefined) return [];
    const state = this.store.state;
    const inScope = state.conversations.filter(
      (item) =>
        options.projectId === undefined ||
        (item.coordinatorOf ?? projectOf(state, item).project?.id) ===
          options.projectId,
    );
    await index.update(inScope, async (id, after, limit) => {
      const channel = await this.host.channels.channel(id);
      try {
        return await channel.transcript(after, limit);
      } finally {
        this.host.channels.releaseChannel(id, channel);
      }
    });
    const byId = new Map(inScope.map((item) => [item.id, item]));
    return index
      .search(query, new Set(byId.keys()), options.limit ?? 10)
      .map((hit) => {
        const conversation = byId.get(hit.conversationId);
        const project =
          conversation === undefined
            ? undefined
            : (state.projects.find(
                (item) => item.id === conversation.coordinatorOf,
              ) ?? projectOf(state, conversation).project);
        return {
          ...hit,
          title:
            conversation === undefined
              ? `conversation ${hit.conversationId}`
              : titleOf(conversation),
          ...(project === undefined ? {} : { project: project.name }),
        };
      });
  }
}
