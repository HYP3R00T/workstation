// What deserves a notification: a question for you, and a conversation that fails, stops or finishes, each with what it
// asks or says. Read by comparing the workspace now with the one seen before, so what was already there when the page
// loaded never notifies. A piece of work finishes once, however many agents had a part in it: Core marks the answers of
// the others as quiet.
import type { ConversationInfo, Workspace } from "@workstation/protocol";
import { failureText, runState } from "@/state/conversations/run-state.ts";

export type Alert = {
  /** The conversation it is about, which it opens. */
  conversation: number;
  kind: "question" | "failed" | "stopped" | "finished";
  /** The question's key, while it is one. */
  question?: string;
  title: string;
  body: string;
};

type Told = Pick<Workspace, "conversations" | "questions">;

/** What was there at the last look. */
export type Seen = {
  conversations: ReadonlyMap<
    number,
    { failed: boolean; stopped: boolean; answeredAt: number | undefined }
  >;
  /** The questions that wait on you, by key. */
  questions: ReadonlySet<string>;
};

const isFailed = (conversation: ConversationInfo) =>
  runState(conversation, false).kind === "failed";

export function seenOf({ conversations, questions = [] }: Told): Seen {
  return {
    conversations: new Map(
      conversations.map((item) => [
        item.id,
        {
          failed: isFailed(item),
          stopped: item.stopped === true,
          answeredAt: item.lastAnswer?.at,
        },
      ]),
    ),
    questions: new Set(
      questions
        .filter((item) => item.state === "pending")
        .map((item) => item.key),
    ),
  };
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The alerts for what changed between `before` and now; none on the first look. */
export function alertsFor(before: Seen | undefined, now: Told): Alert[] {
  if (before === undefined) return [];
  const alerts: Alert[] = [];
  for (const { key, state, conversationId, origin, title } of now.questions ??
    [])
    if (state === "pending" && !before.questions.has(key))
      alerts.push({
        conversation: conversationId,
        kind: "question",
        question: key,
        title: `${origin.title} asks`,
        body: title,
      });
  for (const conversation of now.conversations) {
    const { id, title, failure, stopped, lastAnswer } = conversation;
    const was = before.conversations.get(id);
    if (was === undefined) continue;
    if (isFailed(conversation)) {
      if (!was.failed)
        alerts.push({
          conversation: id,
          kind: "failed",
          title: `${title} failed`,
          body: capital(failureText(failure ?? "")),
        });
    } else if (stopped === true) {
      if (!was.stopped)
        alerts.push({
          conversation: id,
          kind: "stopped",
          title: `${title} stopped`,
          body: "It was stopped before it finished.",
        });
    } else if (
      // Core reads the answer a moment after the work ends, so the answer is what tells, not the end.
      !conversation.busy &&
      lastAnswer !== undefined &&
      lastAnswer.quiet !== true &&
      lastAnswer.at !== was.answeredAt
    )
      alerts.push({
        conversation: id,
        kind: "finished",
        title: `${title} finished`,
        body: lastAnswer.text || "It wrote nothing.",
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
