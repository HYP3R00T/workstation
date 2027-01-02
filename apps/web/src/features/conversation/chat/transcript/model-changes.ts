// Where a conversation went on with another model.

import type { ModelRef } from "@workstation/protocol";
import type { turns } from "@/features/conversation/chat/steps/work-groups.ts";

type Turn = ReturnType<typeof turns>[number];
export type ModelChange = {
  /** The turn it stands before; the number of turns when it stands at the end. */
  index: number;
  from: ModelRef;
  to: ModelRef;
};

const same = (a: ModelRef, b: ModelRef) =>
  a.provider === b.provider && a.modelId === b.modelId;

/** The model that wrote a turn: that of its last answer that did not fail. */
export function writer(turn: Turn): ModelRef | undefined {
  if (turn.kind !== "agent") return undefined;
  const last = turn.items.findLast(
    (item) =>
      item.kind === "assistant" &&
      item.error === undefined &&
      item.model !== undefined,
  );
  return last?.kind === "assistant" ? last.model : undefined;
}

/**
 * Each change, before the message that the new model answers. `chosen` is the model the next message goes to: one that
 * has answered nothing yet stands before what waits for it, or at the end.
 */
export function modelChanges(
  all: readonly Turn[],
  chosen: ModelRef | undefined,
): ModelChange[] {
  const changes: ModelChange[] = [];
  let from: ModelRef | undefined;
  /** The first message since the last answer. */
  let asked: number | undefined;
  const went = (to: ModelRef, index: number) => {
    if (from !== undefined && !same(from, to))
      changes.push({ index: asked ?? index, from, to });
  };
  for (const [index, turn] of all.entries()) {
    if (turn.kind === "item" && turn.item.kind === "user") asked ??= index;
    const to = writer(turn);
    if (to === undefined) continue;
    went(to, index);
    from = to;
    asked = undefined;
  }
  if (chosen !== undefined) went(chosen, all.length);
  return changes;
}
