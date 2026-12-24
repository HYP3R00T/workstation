// The inbox's calls: marking items read, deciding proposals, and moving a work ledger row along. The items come with the workspace.
import type {
  DecideProposal,
  MarkInboxRead,
  UpdateWork,
} from "@workstation/protocol";
import { useEffect } from "react";
import { call } from "@/lib/api.ts";

/** The owner's decision on a proposed change: approving applies it. */
export function decideProposal(
  id: string,
  decision: DecideProposal["decision"],
) {
  return call("POST", `/api/proposals/${id}`, { decision });
}

/** Moves a row of the work ledger along, from the Inbox's Work tab. */
export function updateWork(id: string, patch: UpdateWork) {
  return call("PATCH", `/api/work/${id}`, patch);
}

/** Marks these inbox items read and these conversations' failures seen; with neither, everything. */
export function markInboxRead(what: MarkInboxRead = {}) {
  return call("POST", "/api/inbox/read", what);
}

/** Opening a conversation reads what arrived in it: its unread inbox items are marked read. */
export function useReadInbox(
  inbox:
    | readonly {
        id: number;
        conversationId: number;
        read?: boolean | undefined;
      }[]
    | undefined,
  selected: number | undefined,
): void {
  const ids =
    selected === undefined
      ? ""
      : (inbox ?? [])
          .filter(
            (item) => item.conversationId === selected && item.read !== true,
          )
          .map((item) => item.id)
          .join(",");
  useEffect(() => {
    if (ids !== "" && document.visibilityState === "visible")
      void markInboxRead({ ids: ids.split(",").map(Number) });
  }, [ids]);
}
