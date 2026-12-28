// Search over what was said in past conversations.
import { basename, dirname } from "node:path";
import type {
  FoundLine,
  FoundPage,
  SkillFileContent,
} from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import { readProjectFile } from "../../computer/files/project-files.ts";
import { type PagePlace, TEXT, textsIn } from "../../computer/search/pages.ts";
import { athenaNotesFile, notesFile } from "../coordinators/notes-file.ts";
import { HostPart } from "../host/part.ts";
import {
  projectOf,
  type StoredConversation,
  titleOf,
} from "../workspace/workspace.ts";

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
  ): Promise<PagePlace[]> {
    const index = this.env.search;
    if (index === undefined || projectId === null) return [];
    const files = await this.#texts(projectId);
    return index.pages.search(query, [...files.keys()], limit);
  }

  /** The folders with notes and documents, each with the name of its project; Athena's own has none. */
  #pageFolders(projectId?: string): Map<string, string | undefined> {
    const root = this.store.root();
    const folders = new Map<string, string | undefined>();
    if (projectId === undefined)
      folders.set(dirname(athenaNotesFile(root)), undefined);
    for (const project of this.store.state.projects)
      if (projectId === undefined || project.id === projectId)
        for (const folder of [
          dirname(notesFile(root, project.name)),
          ...project.folders,
        ])
          folders.set(folder, project.name);
    return folders;
  }

  /** Their text files, with the project of each. */
  async #texts(projectId?: string): Promise<Map<string, string | undefined>> {
    const files = new Map<string, string | undefined>();
    for (const [folder, project] of this.#pageFolders(projectId))
      for (const file of await textsIn(folder))
        if (!files.has(file)) files.set(file, project);
    return files;
  }

  /** All of them as they were a moment ago, so that they are not looked up again with every key. */
  #late: { at: number; files: Promise<Map<string, string | undefined>> } = {
    at: 0,
    files: Promise.resolve(new Map()),
  };
  #ofLate(): Promise<Map<string, string | undefined>> {
    if (Date.now() - this.#late.at > 10_000)
      this.#late = { at: Date.now(), files: this.#texts() };
    return this.#late.files;
  }

  /** What the owner types in the search box, in every note and document: those with that name first, then by content. */
  async findPages(query: string, limit: number): Promise<FoundPage[]> {
    const index = this.env.search;
    const wanted = query.trim().toLowerCase();
    if (index === undefined || wanted === "") return [];
    const files = await this.#ofLate();
    const paths = [...files.keys()];
    const places = await index.pages.search(query, paths, limit * 3, true);
    const named = paths
      .filter((path) => basename(path).toLowerCase().includes(wanted))
      .slice(0, limit)
      .map((path) => ({ path, line: 1, snippet: "" }));
    const found = new Map<string, PagePlace>();
    for (const place of [...named, ...places]) {
      const before = found.get(place.path);
      // One line for each file: its best place, also when its name was found.
      if (before === undefined || before.snippet === "")
        found.set(place.path, place);
    }
    return [...found.values()].slice(0, limit).map((place) => {
      const project = files.get(place.path);
      return {
        ...place,
        name: basename(place.path),
        ...(project === undefined ? {} : { project }),
      };
    });
  }

  /** One of those notes and documents, to read. */
  async page(path: string): Promise<SkillFileContent> {
    const content = TEXT.test(path)
      ? await readProjectFile([...this.#pageFolders().keys()], path)
      : undefined;
    if (content === undefined)
      throw new RequestError(404, "There is no such file here.");
    return content;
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
        return await channel.stored.transcript(after, limit);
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
