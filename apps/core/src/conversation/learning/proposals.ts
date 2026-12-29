// Changes that agents suggest to what agents work by: notes, skills, personas and instructions. The owner approves each,
// and can undo it later. docs/develop/learning.md.
import type { DecideProposal, Item, Proposal } from "@workstation/protocol";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import { HostPart } from "../host/part.ts";
import { newId, type WorkspaceState } from "../workspace/workspace.ts";
import { byOwner } from "./habits.ts";
import { putProposal, samePending } from "./suggestions.ts";

export class Proposals extends HostPart {
  /** Those that wait for the owner; what was decided stays in the store. */
  shown(state: WorkspaceState): { proposals?: Proposal[] } {
    const open = (state.proposals ?? []).filter(waits);
    return open.length === 0 ? {} : { proposals: open };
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
  async decide(
    id: string,
    decision: DecideProposal["decision"],
  ): Promise<Proposal> {
    const found = (this.store.state.proposals ?? []).find(
      (item) => item.id === id,
    );
    if (found === undefined) throw new WorkspaceError(404, "No such proposal.");
    if (decision === "undo") {
      if (found.state !== "applied")
        throw new WorkspaceError(409, "There is nothing to undo.");
      return this.#carryOut({ ...found, decidedAt: Date.now() }, "reverted");
    }
    // A change Core made itself waits for the owner too: keeping it changes nothing, rejecting it reverts it.
    const made = found.state === "applied" && waits(found);
    if (found.state !== "pending" && !made)
      throw new WorkspaceError(409, `That proposal is already ${found.state}.`);
    const decided = { ...found, decidedAt: Date.now() };
    const no = decision !== "approve";
    if (!made)
      return no
        ? this.#put({
            ...decided,
            state: "rejected",
            ...(decision === "never" ? { never: true as const } : {}),
          })
        : this.#carryOut(decided, "applied");
    return no ? this.#carryOut(decided, "reverted") : this.#put(decided);
  }

  /** Takes back a learned change for the agent in `caller`, only while it answers the owner. The record stays. */
  async undoLearned(id: string, caller: number): Promise<Proposal> {
    const channel = await this.host.channels.channel(caller);
    try {
      const { items } = await channel.stored.page(undefined, 200);
      if (!ownerAsked(items))
        throw new WorkspaceError(
          403,
          "Only the owner can ask for this, and the message you are answering is not theirs.",
        );
    } finally {
      this.host.channels.releaseChannel(caller, channel);
    }
    const found = (this.store.state.proposals ?? []).find(
      (item) => item.id === id,
    );
    if (found === undefined) throw new WorkspaceError(404, "No such proposal.");
    if (!learned(found))
      throw new WorkspaceError(
        409,
        `Only a learned change that was applied can be undone; this one is ${found.offer === undefined ? found.state : "an offer"}.`,
      );
    return this.decide(id, "undo");
  }

  #put(next: Proposal): Promise<Proposal> {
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
      await this.#apply(proposal, to === "reverted");
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      // What could not be undone still stands.
      if (to === "reverted")
        throw new WorkspaceError(409, `Could not undo it: ${why}`);
      next = {
        ...proposal,
        state: "failed",
        decidedAt: proposal.decidedAt ?? Date.now(),
        error: why,
      };
    }
    return this.#put(next);
  }

  /** Makes a proposal's change, or with `undo` takes it back. */
  async #apply(proposal: Proposal, undo = false): Promise<void> {
    if (proposal.edit !== undefined)
      return this.host.workReview.apply(proposal.edit, undo);
    if (proposal.note === undefined) return;
    const { scope, text, action } = proposal.note;
    if ((action === "add") !== undo) {
      await this.host.notes.remember(
        scope,
        text,
        proposal.conversationId ?? "review",
      );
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
  async applyNow(
    input: Omit<
      Proposal,
      "id" | "state" | "createdAt" | "decidedAt" | "error" | "auto"
    >,
  ): Promise<Proposal | undefined> {
    const made = await this.propose({ ...input, auto: true });
    return made === undefined ? undefined : this.#carryOut(made, "applied");
  }
}

/** Whether the newest message is the owner's own, not one of another agent, a project's report or Core. */
export const ownerAsked = (items: readonly Item[]): boolean =>
  byOwner(
    items.findLast(
      (item) =>
        item.kind === "user" ||
        (item.kind === "note" && item.projectUpdate !== undefined),
    ),
  );

/** A change that was made to what agents work by, and still stands. */
export const learned = ({ state, offer }: Proposal): boolean =>
  state === "applied" && offer === undefined;

const waits = ({ state, auto, decidedAt }: Proposal): boolean =>
  state === "pending" ||
  (auto === true && state === "applied" && decidedAt === undefined);
