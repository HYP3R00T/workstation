import type { Item } from "@workstation/protocol";

type Answer = Extract<Item, { kind: "assistant" }>;
type Turn = { kind: "agent"; items: Item[] } | { kind: "item"; item: Item };

export function finalAnswer(items: readonly Item[]): Answer | undefined {
  const last = items.findLast((item) => item.kind === "assistant");
  return last !== undefined &&
    last.error === undefined &&
    (last.stopReason === "stop" || last.stopReason === "length") &&
    last.blocks.some(
      (block) => block.type === "text" && block.text.text.trim() !== "",
    )
    ? last
    : undefined;
}

/**
 * What stands above the answer instead of being folded into its activity, though the owner did not write it: a handoff
 * from Athena, what a studio's button or a widget sent, and what was written in a preview.
 */
export function standsAlone(item: Item): boolean {
  return (
    item.kind === "user" &&
    (item.from?.source.kind === "preview" ||
      item.from?.source.kind === "studio" ||
      (item.from?.source.kind === "agent" &&
        item.from.trust === "peer" &&
        item.from.wake === "delegation" &&
        item.from.handoff !== undefined))
  );
}

/** A retry stays with the interrupted turn. A report after a reply can start a fresh update. */
export function turns(items: readonly Item[]): Turn[] {
  const out: Turn[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (standsAlone(item)) {
      out.push({ kind: "item", item });
    } else if (
      item.kind === "user" &&
      item.from !== undefined &&
      item.from.trust !== "owner"
    ) {
      if (last?.kind === "agent" && finalAnswer(last.items) === undefined)
        last.items.push(item);
      else out.push({ kind: "agent", items: [item] });
    } else if (item.kind === "assistant" || item.kind === "toolResult") {
      if (last?.kind === "agent") last.items.push(item);
      else out.push({ kind: "agent", items: [item] });
    } else out.push({ kind: "item", item });
  }
  return out;
}

export function splitActivity<P extends { answer?: boolean }>(
  parts: readonly P[],
) {
  return {
    activity: parts.filter((part) => !part.answer),
    reply: parts.filter((part) => part.answer),
  };
}

/** Merge overlapping spans from the same run. Time between a stopped run and its retry isn't work. */
export function elapsedWork(items: readonly Item[]): number | undefined {
  const spans = items.flatMap((item) =>
    item.kind === "assistant" &&
    item.workStartedAt !== undefined &&
    item.workFinishedAt !== undefined &&
    item.workFinishedAt >= item.workStartedAt
      ? [{ start: item.workStartedAt, end: item.workFinishedAt }]
      : [],
  );
  spans.sort((a, b) => a.start - b.start);
  let total = 0;
  let through = 0;
  for (const { start, end } of spans) {
    total += Math.max(0, end - Math.max(start, through));
    through = Math.max(through, end);
  }
  return spans.length === 0 ? undefined : total;
}

/**
 * How long the answer under way, `items` of `all`, has taken. `busySince` is when the conversation started to work: before
 * this answer, when it was asked for while the one before was still being written. What a stopped answer took before it
 * went on counts too, as it does once it is done.
 */
export function workingFor(
  items: readonly Item[],
  all: readonly Item[],
  busySince: number,
  now: number,
): number {
  const own = new Set(items.map((item) => item.id));
  const ended = all.flatMap((item) =>
    item.kind === "assistant" &&
    item.workFinishedAt !== undefined &&
    !own.has(item.id)
      ? [item.workFinishedAt]
      : [],
  );
  const since = Math.max(busySince, ...ended);
  const earlier = items.filter(
    (item) =>
      item.kind === "assistant" &&
      item.workFinishedAt !== undefined &&
      item.workFinishedAt <= since,
  );
  return Math.max(0, now - since) + (elapsedWork(earlier) ?? 0);
}

export function workTime(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return minutes === 0 ? `${seconds}s` : `${minutes}m ${seconds % 60}s`;
}
