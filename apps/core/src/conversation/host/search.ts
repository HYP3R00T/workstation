// Search over what was said in past conversations.
import { dirname } from "node:path";
import type { FoundLine } from "@workstation/protocol";
import { type FoundPage, textsIn } from "../../search/pages.ts";
import { athenaNotesFile, notesFile } from "../notes-file.ts";
import { projectOf, type StoredConversation, titleOf } from "../workspace.ts";
import { HostPart } from "./part.ts";

export class ConversationSearch extends HostPart {
  /** The owner's switch for search by meaning. */
  get meaning() {
    return this.env.search?.meaning;
  }

  #inScope(
    item: StoredConversation,
    projectId: string | null | undefined,
  ): boolean {
    if (projectId === undefined) return true;
    const own =
      item.coordinatorOf ?? projectOf(this.store.state, item).project?.id;
    return projectId === null
      ? own === undefined && item.id !== this.store.coordinatorId
      : own === projectId;
  }

  /** Where an agent may search: Athena everywhere, any other in its project, or among those outside every project. */
  reach(caller: number): { projectId?: string | null } {
    if (caller === this.store.coordinatorId) return {};
    const item = this.store.find(caller);
    return {
      projectId:
        item?.coordinatorOf ??
        projectOf(this.store.state, item).project?.id ??
        null,
    };
  }

  /** The messages around one that a search found, for an agent that may search there. */
  async around(caller: number, id: number, entry: number) {
    const item = this.store.find(id);
    if (
      item === undefined ||
      !this.#inScope(item, this.reach(caller).projectId)
    )
      return [];
    return this.env.search?.around(id, entry, 2) ?? [];
  }

  /** Searches the notes and the documents of a project, or of all of them with Athena's own. */
  async searchPages(
    query: string,
    projectId: string | null | undefined,
    limit = 10,
  ): Promise<FoundPage[]> {
    const index = this.env.search;
    if (index === undefined || projectId === null) return [];
    const root = this.store.root();
    const folders =
      projectId === undefined ? [dirname(athenaNotesFile(root))] : [];
    for (const project of this.store.state.projects)
      if (projectId === undefined || project.id === projectId)
        folders.push(
          dirname(notesFile(root, project.name)),
          ...project.folders,
        );
    const files = new Set<string>();
    for (const folder of folders)
      for (const file of await textsIn(folder)) files.add(file);
    return index.pages.search(query, [...files], limit);
  }

  /**
   * Searches what was said in past conversations: every conversation, or one project's (its coordinator, workers and
   * other conversations), or, with `null`, those outside every project. The index catches up on what is new first.
   */
  async searchConversations(
    query: string,
    options: {
      projectId?: string | null | undefined;
      limit?: number;
      typing?: boolean;
    } = {},
  ): Promise<FoundLine[]> {
    const index = this.env.search;
    if (index === undefined) return [];
    const state = this.store.state;
    const inScope = state.conversations.filter((item) =>
      this.#inScope(item, options.projectId),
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
    if (query === "") return [];
    const hits = await index.search(
      query,
      new Set(byId.keys()),
      options.limit ?? 10,
      options.typing,
    );
    return hits.map((hit) => {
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
