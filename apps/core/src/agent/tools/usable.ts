// Which tools can run in a conversation at all, whatever their switches say.
import type { ToolInfo, ToolState } from "@workstation/protocol";

export type ShownGroup = { id: string; tools: ToolState[] };

/** Why a tool from a file does not run yet. */
export const waits = ({ made }: Pick<ToolInfo, "made">): string | undefined =>
  made === undefined || made.state === "on"
    ? undefined
    : (made.problem ??
      (made.state === "changed"
        ? "Its file changed: waits for your yes"
        : "Waits for your yes"));

/**
 * The groups without the tools no switch makes work there, which are those for workers or for Athena alone, and those
 * that wait for something to be set up in Preferences.
 */
export function usable<T extends ShownGroup>(
  groups: readonly T[],
  entries: readonly { id: string; blockedBy?: () => string | undefined }[],
): T[] {
  const blocked = (id: string) =>
    entries.find((entry) => entry.id === id)?.blockedBy?.() !== undefined;
  return groups
    .filter(({ id }) => !blocked(id))
    .map((group) => ({
      ...group,
      tools: group.tools.filter(
        (tool) =>
          tool.unavailable === undefined ||
          (tool.workersOnly !== true && tool.athenaOnly !== true),
      ),
    }))
    .filter((group) => group.tools.length > 0);
}
