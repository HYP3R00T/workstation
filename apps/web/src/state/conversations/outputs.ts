// The files a conversation changed: those its `write` and `edit` calls name, and those Core saw change on the disk.
import type { ChangedFiles, Item } from "@workstation/protocol";

export type Output = {
  path: string;
  tool: string;
  count: number;
  failed: boolean;
};

function pathOf(json: string): string | undefined {
  try {
    const args = JSON.parse(json) as { path?: unknown };
    return typeof args.path === "string" ? args.path : undefined;
  } catch {
    return undefined;
  }
}

/** Each file once, newest last, with the tool that last touched it. */
export function outputsOf(items: readonly Item[]): Output[] {
  const failed = new Set<string>();
  for (const item of items)
    if (item.kind === "toolResult" && item.isError) failed.add(item.callId);
  const byPath = new Map<string, Output>();
  for (const item of [...items].sort((a, b) => a.id - b.id)) {
    if (item.kind !== "assistant") continue;
    for (const block of item.blocks) {
      if (block.type !== "toolCall") continue;
      if (block.name !== "write" && block.name !== "edit") continue;
      const path = pathOf(block.arguments.text);
      if (path === undefined) continue;
      const before = byPath.get(path);
      byPath.delete(path);
      byPath.set(path, {
        path,
        tool: block.name,
        count: (before?.count ?? 0) + 1,
        failed: failed.has(block.callId),
      });
    }
  }
  return [...byPath.values()];
}

/** What one call changed, as Core saw it. */
export type ChangedCall = ChangedFiles["calls"][number];

/** A turn by its time: from its first step until the next turn's. */
export type TurnSpan = { from: number; to?: number };

export function spanOf(
  items: readonly Item[],
  next: readonly Item[] | undefined,
): TurnSpan | undefined {
  const start = (list: readonly Item[] | undefined) =>
    list?.find((item) => item.kind === "assistant")?.workStartedAt;
  const from = start(items);
  const to = start(next);
  return from === undefined
    ? undefined
    : { from, ...(to === undefined ? {} : { to }) };
}

export const during = (
  calls: readonly ChangedCall[],
  { from, to = Infinity }: TurnSpan,
): ChangedCall[] => calls.filter((call) => call.at >= from && call.at < to);

/** The files the tool calls named and those Core saw change, each once; the last one changed comes last. */
export function withSeen(
  outputs: readonly Output[],
  calls: readonly ChangedCall[],
): Output[] {
  const seen = new Map<string, Output>();
  for (const { tool, files } of calls)
    for (const { path } of files) {
      const count = (seen.get(path)?.count ?? 0) + 1;
      seen.delete(path);
      seen.set(path, { path, tool, count, failed: false });
    }
  const paths = [...seen.keys()];
  return [
    // A call may name a file from its folder; Core gives the whole path.
    ...outputs.filter(
      ({ path }) =>
        !paths.some(
          (full) =>
            full === path || full.endsWith(`/${path.replace(/^\.\//, "")}`),
        ),
    ),
    ...seen.values(),
  ];
}
