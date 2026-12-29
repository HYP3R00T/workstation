// Why conversations' last runs ended without an answer, read from Durable when they stop being busy.
import { failureWords } from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import { type ConversationId, LiveDoc } from "../../models/engine/durable.ts";
import { context, HostPart } from "../host/part.ts";

export type RunFailure = { reason: string; detail?: string };

/** Why a run failed, for the owner. */
export const inWords = (failure: RunFailure): string =>
  failure.detail === undefined ? failure.reason : failureWords(failure.detail);

export class RunFailures extends HostPart {
  readonly #why = new Map<number, string>();

  /** Why a conversation's last run failed, in words, or `aborted` when it was stopped. */
  of(id: number): string | undefined {
    return this.#why.get(id);
  }

  /** A new run clears the last one's failure, as Durable does. */
  clear(id: number): void {
    this.#why.delete(id);
  }

  /**
   * Reads why each conversation's last run failed, if it did, and tells clients when that changed. Returns each
   * conversation still idle with its failure (reason and detail), or undefined when its run ended without one.
   */
  async read(
    ids: readonly number[],
  ): Promise<Map<number, RunFailure | undefined>> {
    const idle = new Map<number, RunFailure | undefined>();
    const { busy } = this.host.runs;
    try {
      const found = await this.env.harness.commit(async (tx) => {
        const result = new Map<number, string | undefined>();
        for (const id of ids) {
          const live = await tx.doc(LiveDoc, id as ConversationId);
          const reason = live.runFailure?.reason;
          // A reset is the owner's own doing, not a failure to point out; a stop is kept apart from failures.
          // What the model's provider said goes in plain words; the raw text stays in the conversation.
          const detail = live.runFailure?.detail;
          result.set(
            id,
            reason === "reset"
              ? undefined
              : reason === "model_error" && detail !== undefined
                ? failureWords(detail)
                : reason,
          );
          if (!busy.has(id))
            idle.set(
              id,
              reason === undefined || reason === "reset"
                ? undefined
                : {
                    reason,
                    ...given({ detail: live.runFailure?.detail }),
                  },
            );
        }
        return result;
      }, context);
      let changed = false;
      for (const [id, reason] of found) {
        // It started again meanwhile: that run's outcome is not known yet.
        if (busy.has(id) || this.#why.get(id) === reason) continue;
        if (reason === undefined) this.#why.delete(id);
        else this.#why.set(id, reason);
        changed = true;
      }
      if (changed) this.store.publish();
    } catch (error) {
      this.env.log.warn("could not read how runs ended", { error });
    }
    return idle;
  }
}
