// What the merge recovery needs from the host: the ledger's rows, and a way to tell the conversation that asked.
import { join } from "node:path";
import { QUESTION_ANSWER_ENTRY } from "../../models/engine/mapping.ts";
import { ownerFolder } from "../host/env.ts";
import { context } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";
import type { ConversationOptions } from "../options.ts";
import { MergeRecovery } from "./merge-recovery.ts";
import { mergeOutcomeMessage } from "./merge-settle.ts";
import { putWork } from "./work.ts";

export function mergeRecovery(
  host: HostParts,
  options: ConversationOptions,
): MergeRecovery {
  const machineHome = options.machineHome ?? ownerFolder(options);
  return new MergeRecovery(
    {
      merge: join(machineHome, "core", "merges.jsonl"),
      update: join(machineHome, "core", "updates.jsonl"),
    },
    {
      work: () => host.store.state.work ?? [],
      stopping: () => host.runs.draining,
      exists: (id) => host.store.resolve(id) !== undefined,
      tell: async (id, requestId, text, updated) => {
        const { conversation } = await host.channels.channel(id);
        await conversation.commit(async (tx) => {
          await conversation.admit(tx, {
            type: "input",
            requestId,
            whenBusy: "followUp",
            onAbort: "keep",
            entry: { kind: QUESTION_ANSWER_ENTRY, data: { text } },
            content: mergeOutcomeMessage(text, updated),
          });
        }, context);
      },
      update: (id, update) =>
        host.store.update(async (state) => {
          const work = state.work ?? [];
          const row = work.find((item) => item.id === id);
          const next = row && update(row);
          return next === undefined
            ? state
            : { ...state, work: putWork(work, next) };
        }),
    },
    options.log,
  );
}
