// What goes on in a project or with Athena, all its conversations taken together: for its tab and for its row on Home.
import type { Workspace } from "@workstation/protocol";
import type { Status } from "@workstation/ui";
import { runState } from "./run-state.ts";
import { talksIn } from "./spaces.ts";

export type SpaceState = {
  status: Extract<Status, "waiting" | "failed" | "working" | "new"> | undefined;
  /** How many conversations are in that state. */
  count: number;
  /** When something in it was last said or done. */
  usedAt: number | undefined;
};

/** What asks for the person comes before what goes on by itself. */
const ORDER = ["waiting", "failed", "working", "unread"] as const;

export function spaceState(
  workspace: Workspace,
  key: string,
  unread: ReadonlySet<number>,
): SpaceState {
  const talks = talksIn(workspace, key);
  const kinds = talks.map((item) => runState(item, unread.has(item.id)).kind);
  const kind = ORDER.find((item) => kinds.includes(item));
  return {
    status: kind === "unread" ? "new" : kind,
    count: kinds.filter((item) => item === kind).length,
    usedAt:
      talks.length === 0
        ? undefined
        : Math.max(...talks.map((item) => item.updatedAt)),
  };
}
