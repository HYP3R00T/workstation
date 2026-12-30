// What goes on in a project or with Athena, all its conversations taken together: for its tab and for its row on Home.
import type { Workspace } from "@workstation/protocol";
import type { Status } from "@workstation/ui";
import { markState } from "@/state/conversations/run-state.ts";
import { talksIn } from "./spaces.ts";

export type SpaceState = {
  status: Extract<Status, "waiting" | "failed" | "working" | "new"> | undefined;
  /** The same for its row in the projects list, which leaves a failure to the conversation's own row. */
  dot: Extract<Status, "waiting" | "working" | "new"> | undefined;
  /** How many conversations are in that state. */
  count: number;
  /** When something in it was last said or done. */
  usedAt: number | undefined;
};

/** The state in a few words, for a row that has room for them. */
export function spaceWords({ status, count }: SpaceState): string | undefined {
  switch (status) {
    case "waiting":
      return count === 1 ? "Needs you" : `${count} need you`;
    case "failed":
      return count === 1 ? "Failed" : `${count} failed`;
    case "working":
      return count === 1 ? "Working" : `${count} working`;
    case "new":
      return count === 1 ? "New answer" : `${count} new answers`;
    default:
      return undefined;
  }
}

/** What asks for the person comes before what goes on by itself. */
const ORDER = ["waiting", "failed", "unread", "working"] as const;

export function spaceState(
  workspace: Workspace,
  key: string,
  unread: ReadonlySet<number>,
): SpaceState {
  const talks = talksIn(workspace, key);
  const kinds = talks.map((item) => markState(workspace, item, unread).kind);
  const kind = ORDER.find((item) => kinds.includes(item));
  const dot = ORDER.filter((item) => item !== "failed").find((item) =>
    kinds.includes(item),
  );
  return {
    status: kind === "unread" ? "new" : kind,
    dot: dot === "unread" ? "new" : dot,
    count: kinds.filter((item) => item === kind).length,
    usedAt:
      talks.length === 0
        ? undefined
        : Math.max(...talks.map((item) => item.updatedAt)),
  };
}
