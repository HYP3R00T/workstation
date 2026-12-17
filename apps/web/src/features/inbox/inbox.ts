// The inbox's one call: marking items read. The items themselves come with the workspace.
import { useEffect } from "react";
import { call } from "@/lib/api.ts";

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
