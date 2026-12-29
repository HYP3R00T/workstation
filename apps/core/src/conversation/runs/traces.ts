// What a run did, step by step, read from the conversation's stored entries.
import type { RunTrace } from "@workstation/protocol";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { ConversationId } from "../../models/engine/durable.ts";
import { runsOf } from "../../models/engine/trace.ts";
import { context, HostPart } from "../host/part.ts";

/** How far back a look for a run goes at a time, and at most. */
const PAGE = 300;
const MOST = 6000;

export class Traces extends HostPart {
  /** A conversation's newest runs, oldest first. */
  async runs(id: number, count: number): Promise<RunTrace[]> {
    return (await this.#read(id, (runs) => runs.length > count)).slice(-count);
  }

  /** One run: the one entry `entry` is part of, else the one going on at `at`, else the newest. */
  async run(
    id: number,
    { entry, at }: { entry?: number | undefined; at?: number | undefined } = {},
  ): Promise<RunTrace> {
    const before = (run: RunTrace) =>
      entry !== undefined ? run.id <= entry : at === undefined || run.at <= at;
    const runs = await this.#read(
      id,
      (found) => found.filter(before).length > 1,
    );
    const found = runs.findLast(before);
    if (found === undefined) throw new WorkspaceError(404, "No such run.");
    return found;
  }

  /** Reads backwards until `enough` says the runs found so far will do. */
  async #read(
    id: number,
    enough: (runs: RunTrace[]) => boolean,
  ): Promise<RunTrace[]> {
    return this.env.harness.commit(async (tx) => {
      const conversationId = id as ConversationId;
      if ((await tx.conversation(conversationId)) === undefined)
        throw new WorkspaceError(404, "No such conversation.");
      const query = { conversationId, order: "descending" } as const;
      const entries = [];
      const times = new Map();
      let page = await tx.scanEntries(query, PAGE);
      for (;;) {
        entries.unshift(...page.items.toReversed());
        for (const { byTaskId } of page.items)
          if (byTaskId !== undefined && !times.has(Number(byTaskId)))
            times.set(Number(byTaskId), await tx.task(byTaskId));
        const runs = runsOf(id, entries, times);
        if (enough(runs) || page.next === undefined || entries.length >= MOST)
          return runs;
        page = await tx.scanEntries(query, PAGE, page.next);
      }
    }, context);
  }
}
