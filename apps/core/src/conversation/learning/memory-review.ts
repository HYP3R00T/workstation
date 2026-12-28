// The reviews that suggest changes to the notes: on request, and after a coordinator's turn.
import type { Proposal } from "@workstation/protocol";
import { prompts } from "../../base/prompts/registry.ts";
import { athenaNotesFile, notesFile } from "../coordinators/notes-file.ts";
import { HostPart } from "../host/part.ts";
import { parseSuggestions } from "./suggestions.ts";

export class MemoryReview extends HostPart {
  /** When each coordinator or Lead conversation was last read for notes, and those being read now. */
  readonly #learnedAt = new Map<number, number>();
  readonly #learning = new Set<number>();

  /** After a coordinator or Lead turn: the learning model reads it and keeps what is worth remembering. */
  learnFrom(id: number): void {
    const stored = this.store.find(id);
    const lead = stored?.coordinatorOf;
    if (
      !this.env.learning() ||
      this.host.runs.draining ||
      this.#learning.has(id) ||
      "missing" in this.env.learner() ||
      (id !== this.store.coordinatorId && lead === undefined)
    )
      return;
    this.#learning.add(id);
    void this.reviewMemory({ conversationId: id, scope: lead })
      .catch((error: unknown) =>
        this.env.log.warn(`learning from conversation ${id}: ${String(error)}`),
      )
      .finally(() => this.#learning.delete(id));
  }

  /**
   * The memory review: the learning model reads what was said since the last review (a day back at most, the first
   * time) and the notes as they are, and proposes notes to add or drop. Returns the proposals it made.
   */
  async reviewMemory(
    only:
      | { conversationId: number; scope: string | undefined }
      | undefined = undefined,
  ): Promise<Proposal[]> {
    const index = this.env.search;
    if (index === undefined) return [];
    const now = Date.now();
    // One conversation's turn (after it, see #learnFrom): what it said since it was last read, an hour back at most.
    const since =
      only === undefined
        ? Math.max(this.store.state.reviewedAt ?? 0, now - 24 * 60 * 60 * 1000)
        : Math.max(
            this.#learnedAt.get(only.conversationId) ?? 0,
            now - 60 * 60 * 1000,
          );
    await this.host.search.searchConversations("", {});
    const state = this.store.state;
    const titles = new Map(
      state.conversations.map((item) => [item.id, item.title]),
    );
    const lines = index.recent(
      since,
      new Set(only === undefined ? titles.keys() : [only.conversationId]),
      30_000,
    );
    if (only !== undefined) this.#learnedAt.set(only.conversationId, now);
    await this.host.notes.readNotes("global");
    for (const project of state.projects)
      await this.host.notes.readNotes(project.id);
    const notes = this.store.state.notes ?? [];
    const scopeName = (scope: string) =>
      scope === "global"
        ? "global"
        : (state.projects.find((item) => item.id === scope)?.name ?? scope);
    const input = [
      "Notes now:",
      ...(notes.length === 0
        ? ["(none)"]
        : notes.map((note) => `- [${scopeName(note.scope)}] ${note.text}`)),
      "",
      `Projects: ${state.projects.map((item) => item.name).join(", ") || "(none)"}`,
      "",
      "Conversations since the last review:",
      ...(lines.length === 0
        ? ["(nothing new)"]
        : lines.map(
            (line) =>
              `[${titles.get(line.conversationId) ?? line.conversationId}] ${line.role === "user" ? "Message" : "Agent"}: ${line.text}`,
          )),
    ].join("\n");
    const made: Proposal[] = [];
    if (lines.length > 0) {
      const answer = await this.host.background.askBackground(
        "notes",
        only?.conversationId,
        prompts.text("review.memory"),
        input,
      );
      for (const item of parseSuggestions(answer).slice(0, 8)) {
        const text = item.text?.trim() ?? "";
        const action: "add" | "remove" =
          item.action === "remove" ? "remove" : "add";
        const raw = item.scope?.trim() ?? "global";
        const project = state.projects.find(
          (p) => p.id === raw || p.name.toLowerCase() === raw.toLowerCase(),
        );
        // A Lead keeps notes for its own project only.
        const scope = only?.scope ?? project?.id ?? "global";
        if (text === "" || text.length > 600) continue;
        if (
          action === "remove" &&
          !notes.some((note) => note.scope === scope && note.text === text)
        )
          continue;
        const target =
          scope === "global"
            ? athenaNotesFile(this.store.root())
            : notesFile(this.store.root(), project?.name ?? scope);
        const change = {
          target,
          note: { scope, action, text },
          reason:
            item.reason?.trim().slice(0, 300) || "From the memory review.",
          ...(only === undefined
            ? {}
            : { conversationId: only.conversationId }),
        };
        // After a turn, a fact is kept at once; dropping a note always waits for the owner.
        const proposal =
          only !== undefined && action === "add"
            ? await this.host.proposals.applyNow(change)
            : await this.host.proposals.propose(change);
        if (proposal !== undefined) made.push(proposal);
      }
    }
    if (only === undefined)
      await this.store.update(async (current) => ({
        ...current,
        reviewedAt: now,
      }));
    return made;
  }
}
