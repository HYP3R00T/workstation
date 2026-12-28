// The owner's Inbox: what arrived without them asking, and which failures they have seen.
import type { InboxItem, MarkInboxRead } from "@workstation/protocol";
import { HostPart } from "../host/part.ts";
import type { StoredInboxItem } from "../workspace/workspace.ts";

/** How many inbox items Core keeps. */
const INBOX_KEEP = 100;

export class Inbox extends HostPart {
  /** Adds an item to the owner's inbox, unless one with its key is there. The newest hundred are kept. */
  addInbox(
    item: Omit<InboxItem, "id" | "at" | "read"> & { key?: string },
  ): Promise<void> {
    return this.store.update(async (state) => {
      const inbox = state.inbox ?? [];
      if (item.key !== undefined && inbox.some((old) => old.key === item.key))
        return state;
      const line = item.text.replace(/\s+/g, " ").trim();
      const next: StoredInboxItem = {
        ...item,
        id: Math.max(0, ...inbox.map((old) => old.id)) + 1,
        at: Date.now(),
        text: line.length > 280 ? `${line.slice(0, 279)}…` : line,
      };
      return { ...state, inbox: [next, ...inbox].slice(0, INBOX_KEEP) };
    });
  }

  /** Marks inbox items read and failures seen: these, or with neither named, everything. */
  async markInboxRead({ ids, failures }: MarkInboxRead = {}): Promise<void> {
    const all = ids === undefined && failures === undefined;
    if (all || failures !== undefined)
      await this.seeFailures(
        (id) =>
          this.host.failures.of(id) !== undefined &&
          (all || failures?.includes(id) === true),
        true,
      );
    if (!all && ids === undefined) return;
    await this.store.update(async (state) => {
      const inbox = state.inbox ?? [];
      if (
        !inbox.some(
          (item) => item.read !== true && (ids?.includes(item.id) ?? true),
        )
      )
        return state;
      return {
        ...state,
        inbox: inbox.map((item) =>
          ids === undefined || ids.includes(item.id)
            ? { ...item, read: true }
            : item,
        ),
      };
    });
  }

  /** Marks the last failure of the conversations `which` picks as seen by the owner, or with undefined, not. */
  seeFailures(
    which: (id: number) => boolean,
    seen: true | undefined,
  ): Promise<void> {
    return this.store.update(async (state) => {
      if (
        !state.conversations.some(
          (item) => which(item.id) && item.failureSeen !== seen,
        )
      )
        return state;
      return {
        ...state,
        conversations: state.conversations.map((item) => {
          if (!which(item.id)) return item;
          const { failureSeen: _seen, ...rest } = item;
          return seen === true ? { ...rest, failureSeen: true } : rest;
        }),
      };
    });
  }
}
