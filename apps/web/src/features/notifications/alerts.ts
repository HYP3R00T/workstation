// What deserves a notification: a conversation that starts waiting on you, fails, or finishes. Read by comparing each
// conversation's run state now with the one seen before, so a state that was already there when the page loaded
// never notifies.
import type { ConversationInfo } from "@workstation/protocol";
import {
  failureText,
  type RunState,
  runState,
} from "@/features/conversations/run-state.ts";

export type Alert = {
  id: number;
  kind: "waiting" | "failed" | "finished";
  title: string;
  body: string;
};

/** Each conversation's run state, by id. */
export type Seen = ReadonlyMap<number, RunState["kind"]>;

export function seenOf(conversations: readonly ConversationInfo[]): Seen {
  return new Map(
    conversations.map((item) => [item.id, runState(item, false).kind]),
  );
}

/** The alerts for what changed between `before` and `conversations`; none on the first look. */
export function alertsFor(
  before: Seen | undefined,
  conversations: readonly ConversationInfo[],
): Alert[] {
  if (before === undefined) return [];
  const alerts: Alert[] = [];
  for (const conversation of conversations) {
    const was = before.get(conversation.id);
    if (was === undefined) continue;
    const state = runState(conversation, false);
    const title = conversation.title;
    if (state.kind === "waiting" && was !== "waiting")
      alerts.push({
        id: conversation.id,
        kind: "waiting",
        title,
        body: "Waiting for your answer.",
      });
    else if (state.kind === "failed" && was !== "failed")
      alerts.push({
        id: conversation.id,
        kind: "failed",
        title,
        body: `Failed: ${failureText(state.reason)}`,
      });
    else if (state.kind === "idle" && was === "working")
      alerts.push({
        id: conversation.id,
        kind: "finished",
        title,
        body: conversation.stopped === true ? "Stopped." : "Finished.",
      });
  }
  return alerts;
}

/** How many conversations wait on you or failed, for the tab title. */
export function needsYou(conversations: readonly ConversationInfo[]): number {
  return conversations.filter((item) => {
    if (item.archived === true) return false;
    const kind = runState(item, false).kind;
    return kind === "waiting" || kind === "failed";
  }).length;
}

/** The page title with the count in front when there is one. */
export function titleWith(count: number, title = "Workstation"): string {
  return count === 0 ? title : `(${count}) ${title}`;
}
