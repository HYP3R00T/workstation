// Which conversation comes after the one that is open, going through them from the latest and round to the start again.
import type { ConversationInfo } from "@workstation/protocol";

type Listed = Pick<
  ConversationInfo,
  "id" | "updatedAt" | "archived" | "coordinatorOf"
>;

export function neighbour(
  all: readonly Listed[],
  open: number | undefined,
  step: 1 | -1,
): number | undefined {
  const ids = all
    .filter(
      (item) => item.archived !== true && item.coordinatorOf === undefined,
    )
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((item) => item.id);
  const at = open === undefined ? -1 : ids.indexOf(open);
  // From something that is not in the list, the latest comes first either way.
  const next = at < 0 ? ids[0] : ids.at((at + step) % ids.length);
  return next === open ? undefined : next;
}
