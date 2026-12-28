// The files a conversation read, from its `read` calls: what it looked at to answer, once each.
import type { Item } from "@workstation/protocol";
import {
  type ChangedCall,
  type Output,
  outputsOf,
  withSeen,
} from "@/state/conversations/outputs.ts";

export type Source = { path: string; count: number };

function pathOf(json: string): string | undefined {
  try {
    const args = JSON.parse(json) as { path?: unknown };
    return typeof args.path === "string" ? args.path : undefined;
  } catch {
    return undefined;
  }
}

/** Each file once, in the order first read, with how many times it was read. A call that failed does not count. */
export function sourcesOf(items: readonly Item[]): Source[] {
  const failed = new Set<string>();
  for (const item of items)
    if (item.kind === "toolResult" && item.isError) failed.add(item.callId);
  const byPath = new Map<string, Source>();
  for (const item of [...items].sort((a, b) => a.id - b.id)) {
    if (item.kind !== "assistant") continue;
    for (const block of item.blocks) {
      if (block.type !== "toolCall" || block.name !== "read") continue;
      if (failed.has(block.callId)) continue;
      const path = pathOf(block.arguments.text);
      if (path === undefined) continue;
      byPath.set(path, { path, count: (byPath.get(path)?.count ?? 0) + 1 });
    }
  }
  return [...byPath.values()];
}

/** What a conversation changed, and what it only read: a file it did both to is among the changed ones. */
export function filesOf(
  items: readonly Item[],
  calls: readonly ChangedCall[] = [],
): {
  changed: Output[];
  read: Source[];
} {
  const changed = withSeen(outputsOf(items), calls);
  return {
    changed,
    read: sourcesOf(items).filter(
      ({ path }) =>
        !changed.some(
          (file) => file.path === path || file.path.endsWith(`/${path}`),
        ),
    ),
  };
}
