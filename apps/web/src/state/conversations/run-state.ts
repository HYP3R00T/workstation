// What each conversation is doing, for its row in the list: working (with how long), waiting on the owner, failed, or
// finished since it was last looked at. Core says the first three; "finished, not seen" is this browser's own.
import type { ConversationInfo } from "@workstation/protocol";
import type { Status } from "@workstation/ui";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export type RunState =
  | { kind: "working"; since: number | undefined }
  | { kind: "waiting" }
  /** Waiting on a question the owner set aside for later: it does not count as needing them. */
  | { kind: "parked" }
  /** A worker that starts once others have ended, or once there is memory for it. */
  | { kind: "queued"; forMemory?: boolean }
  | { kind: "failed"; reason: string }
  | { kind: "unread" }
  | { kind: "idle" };

export function runState(
  conversation: ConversationInfo,
  unread: boolean,
): RunState {
  if (conversation.busy)
    return conversation.waiting === true
      ? { kind: conversation.parked === true ? "parked" : "waiting" }
      : { kind: "working", since: conversation.busySince };
  if (conversation.queued === true)
    return {
      kind: "queued",
      ...(conversation.waitsForMemory === true ? { forMemory: true } : {}),
    };
  // A worker that ended with open questions has still finished: the questions are its delegator's to settle, and only
  // an ask_human of the delegator's waits on the owner. So `asking` never makes a conversation wait here.
  if (conversation.failure !== undefined)
    return { kind: "failed", reason: conversation.failure };
  return unread ? { kind: "unread" } : { kind: "idle" };
}

/** What a worker that waits for memory says, in place of waiting its turn. */
export const FOR_MEMORY = "Waiting for memory";

/** Durable's reasons a run ended without an answer, in words. */
const FAILURE: Record<string, string> = {
  model_error: "the provider sent no reason",
  no_model: "its model is not available, choose another",
  faulted: "something in Core failed, see Activity",
  orphaned: "its work could not continue, send it again",
  interrupted: "Core restarted mid-answer, continue it",
  restart_limit: "it was cut off too many times, see Activity",
  nothing_to_answer: "there was nothing to answer",
  turn_limit: "it reached its tool step limit, continue it",
};

/** Why a run failed, in words. Core gives a provider's error in words already. */
export function failureText(reason: string): string {
  return FAILURE[reason] ?? reason;
}

/** "12s", "3m", "1h 5m": how long something has run. */
export function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
}

const STORAGE_KEY = "workstation.unread";

function stored(): Set<number> {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "[]",
    );
    return new Set(
      Array.isArray(value)
        ? value.filter((id): id is number => typeof id === "number")
        : [],
    );
  } catch {
    return new Set();
  }
}

/**
 * The conversations that finished an answer while you looked elsewhere, kept in this browser. One becomes unread when
 * it stops working while it is not on screen, and read again when you open it. A schedule's look that found nothing
 * leaves it as it was.
 */
export function useUnread(
  conversations: readonly ConversationInfo[] | undefined,
  onScreen: readonly number[],
): void {
  const [unread, setUnread] = useState(stored);
  const wasBusy = useRef<Set<number> | undefined>(undefined);
  /** Those that were read when their work ended, with their answer before that, until it is known what the new one says. */
  const wasRead = useRef(new Map<number, number | undefined>());
  /** When each answered last, at the last look. */
  const answered = useRef(new Map<number, number | undefined>());
  useEffect(() => {
    if (conversations === undefined) return;
    const busy = new Set(
      conversations.filter((item) => item.busy).map((item) => item.id),
    );
    const before = wasBusy.current;
    wasBusy.current = busy;
    const known = new Set(conversations.map((item) => item.id));
    const nothing: number[] = [];
    for (const { id, lastAnswer } of conversations) {
      if (before?.has(id) && !busy.has(id) && !shared.has(id))
        wasRead.current.set(id, answered.current.get(id));
      if (
        wasRead.current.has(id) &&
        lastAnswer?.at !== wasRead.current.get(id)
      ) {
        wasRead.current.delete(id);
        if (lastAnswer?.nothing === true) nothing.push(id);
      }
      answered.current.set(id, lastAnswer?.at);
    }
    setUnread((current) => {
      const next = new Set([...current].filter((id) => known.has(id)));
      if (before !== undefined)
        for (const id of before)
          if (!busy.has(id) && !onScreen.includes(id) && known.has(id))
            next.add(id);
      for (const id of nothing) next.delete(id);
      for (const id of onScreen) next.delete(id);
      return next.size === current.size &&
        [...next].every((id) => current.has(id))
        ? current
        : next;
    });
  }, [conversations, onScreen]);
  useEffect(() => {
    mark = (id, on) =>
      setUnread((current) => {
        if (current.has(id) === on) return current;
        const next = new Set(current);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
    return () => {
      mark = undefined;
    };
  }, []);
  useEffect(() => {
    shared = unread;
    for (const listener of listeners) listener();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...unread]));
    } catch {
      // Storage is full or blocked: unread marks last until the page reloads.
    }
  }, [unread]);
}

let shared: ReadonlySet<number> = new Set();
let mark: ((id: number, on: boolean) => void) | undefined;

/** Marks a conversation unread, to come back to, or read. */
export function markUnread(id: number, on: boolean) {
  mark?.(id, on);
}
const listeners = new Set<() => void>();

/** The unread set `useUnread` keeps, for other views such as a project's board. */
export function useUnreadSet(): ReadonlySet<number> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shared,
  );
}

/** The status colour and icon for a run state; an idle conversation is done, or stopped when its last run was. */
export function statusOf(
  kind: RunState["kind"] | "done" | "stopped",
  stopped = false,
): Status {
  switch (kind) {
    case "working":
    case "waiting":
    case "parked":
    case "queued":
    case "failed":
    case "stopped":
      return kind;
    case "unread":
      return "new";
    default:
      return stopped ? "stopped" : "done";
  }
}
