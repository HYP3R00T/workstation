// The files a conversation wrote or edited, from its `write` and `edit` calls.
import type { Item } from "@workstation/protocol";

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
