// Changes to the notes that agents suggest, which the owner approves or reverts, and the reviews that suggest them: on
// request, and after a coordinator's turn.
import type { Proposal } from "@workstation/protocol";
import { prompts } from "../../prompts/registry.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { athenaNotesFile, notesFile } from "../notes-file.ts";
import { parseSuggestions, putProposal, samePending } from "../proposals.ts";
import { newId, type WorkspaceState } from "../workspace.ts";
import { HostPart } from "./part.ts";

export class MemoryReview extends HostPart {
  /** When each coordinator or Lead conversation was last read for notes, and those being read now. */
  readonly #learnedAt = new Map<number, number>();
  readonly #learning = new Set<number>();

  proposalsShown(state: WorkspaceState): { proposals?: Proposal[] } {
    return state.proposals === undefined || state.proposals.length === 0
      ? {}
      : { proposals: state.proposals };
  }

  /** Adds a pending proposal, unless the same one is pending already. */
  propose(
    input: Omit<Proposal, "id" | "state" | "createdAt" | "decidedAt" | "error">,
  ): Promise<Proposal | undefined> {
    return this.store.change(async (state) => {
      const list = state.proposals ?? [];
      if (samePending(list, input)) return { state, result: undefined };
      const item: Proposal = {
        ...input,
        id: newId().slice(0, 8),
        state: "pending",
        createdAt: Date.now(),
      };
      return {
        state: { ...state, proposals: putProposal(list, item) },
        result: item,
      };
    });
  }

  /** The owner's decision: approving applies the change at once, and a failure is kept with its reason. */
  async decideProposal(
    id: string,
    decision: "approve" | "reject",
  ): Promise<Proposal> {
    const found = (this.store.state.proposals ?? []).find(
      (item) => item.id === id,
    );
    if (found === undefined) throw new WorkspaceError(404, "No such proposal.");
    // A change Core made itself waits for the owner too: keeping it changes nothing, rejecting it reverts it.
    const made =
      found.auto === true &&
      found.state === "applied" &&
      found.decidedAt === undefined;
    if (found.state !== "pending" && !made)
      throw new WorkspaceError(409, `That proposal is already ${found.state}.`);
    const decided = { ...found, decidedAt: Date.now() };
    if (!made)
      return decision === "reject"
        ? this.#putProposal({ ...decided, state: "rejected" })
        : this.#carryOut(decided, "applied");
    return decision === "reject"
      ? this.#carryOut(decided, "reverted")
      : this.#putProposal(decided);
  }

  #putProposal(next: Proposal): Promise<Proposal> {
    return this.store.change(async (state) => ({
      state: { ...state, proposals: putProposal(state.proposals ?? [], next) },
      result: next,
    }));
  }

  /** Applies or reverts a proposal and keeps how it went: a failure with its reason. */
  async #carryOut(
    proposal: Proposal,
    to: "applied" | "reverted",
  ): Promise<Proposal> {
    let next: Proposal = { ...proposal, state: to };
    try {
      await this.#applyProposal(proposal, to === "reverted");
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      next = {
        ...proposal,
        state: "failed",
        decidedAt: proposal.decidedAt ?? Date.now(),
        error: to === "reverted" ? `Could not revert: ${why}` : why,
      };
    }
    return this.#putProposal(next);
  }

  /** Keeps or drops a proposal's note, or with `undo` the opposite. */
  async #applyProposal(proposal: Proposal, undo = false): Promise<void> {
    const { scope, text } = proposal.note;
    const action = undo
      ? proposal.note.action === "add"
        ? "remove"
        : "add"
      : proposal.note.action;
    if (action === "add") {
      await this.host.notes.remember(scope, text);
      return;
    }
    await this.host.notes.readNotes(scope);
    const note = (this.store.state.notes ?? []).find(
      (item) => item.scope === scope && item.text === text.trim(),
    );
    if (note === undefined) throw new Error("That note is no longer there.");
    await this.host.notes.forget(note.id, scope);
  }

  /**
   * Makes a change at once and keeps it as a proposal the owner may revert from the Inbox. Returns it, or undefined
   * when the same change is pending already.
   */
  async #applyNow(
    input: Omit<
      Proposal,
      "id" | "state" | "createdAt" | "decidedAt" | "error" | "auto"
    >,
  ): Promise<Proposal | undefined> {
    const made = await this.propose({ ...input, auto: true });
    return made === undefined ? undefined : this.#carryOut(made, "applied");
  }

  /** After a coordinator or Lead turn: the background model reads it and keeps what is worth remembering. */
  learnFrom(id: number): void {
    const stored = this.store.find(id);
    const lead = stored?.coordinatorOf;
    if (
      !this.env.learning() ||
      this.host.runs.draining ||
      this.#learning.has(id) ||
      "missing" in this.env.background() ||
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
   * The memory review: the background model reads what was said since the last review (a day back at most, the first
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
            ? await this.#applyNow(change)
            : await this.propose(change);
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
