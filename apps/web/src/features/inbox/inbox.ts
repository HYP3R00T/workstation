// The inbox's calls: marking items read, deciding proposals, and moving a work ledger row along. The items come with the workspace.
import type { UpdateWork } from "@workstation/protocol";
import { useEffect } from "react";
import { call } from "@/lib/api.ts";

/** The owner's decision on a proposed change: approving applies it. */
export function decideProposal(id: string, decision: "approve" | "reject") {
  return call("POST", `/api/proposals/${id}`, { decision });
}

/** Moves a row of the work ledger along, from the Inbox's Work tab. */
export function updateWork(id: string, patch: UpdateWork) {
  return call("PATCH", `/api/work/${id}`, patch);
}

/** Marks these inbox items read, or all of them. */
export function markInboxRead(ids?: number[]) {
  return call("POST", "/api/inbox/read", ids === undefined ? {} : { ids });
}

/** How many inbox items are unread. */
export function unreadCount(
  inbox: readonly { read?: boolean | undefined }[] | undefined,
): number {
  return inbox?.filter((item) => item.read !== true).length ?? 0;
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
      void markInboxRead(ids.split(",").map(Number));
  }, [ids]);
}
