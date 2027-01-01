// A conversation goes from Claude Code to a model of a provider. Claude Code keeps its own session short, while the record
// of the whole talk stays with Workstation, so a long one goes on from a short account of it instead.
import type { Message, UserMessage } from "../../engine/ai.ts";
import { CLAUDE_CODE } from "../models.ts";
import {
  accountFor,
  atLastAnswer,
  markOf,
  summaryFor,
  wordsOf,
} from "./request.ts";
import type { SavedSessions } from "./saved.ts";

/**
 * What stands in place of a long talk from now on: an account of it, and the messages that still wait for an answer.
 * Undefined where the talk can be sent whole. `window` is how many tokens the model takes.
 */
export function accountOf(
  sessions: SavedSessions,
  conversation: number,
  messages: readonly Message[],
  window: number | undefined,
): [UserMessage, ...UserMessage[]] | undefined {
  const { before, waiting } = atLastAnswer(messages);
  const inputs = before.filter(
    (message) => message.role === "user" || message.role === "toolResult",
  );
  const text = accountFor(
    before.map(withoutSkills),
    summaryFor(sessions.of(conversation)?.summary, inputs),
    CLAUDE_CODE,
    window,
  );
  return text === undefined
    ? undefined
    : [
        { role: "user", content: text, timestamp: Date.now() },
        ...waiting.filter((message) => message.role === "user"),
      ];
}

/**
 * A skill's text is left out: who goes on gets the skills in use whole, beside the account
 * (conversation/runs/after-summary.ts).
 */
export const withoutSkills = (message: Message): Message =>
  message.role !== "user"
    ? message
    : {
        ...message,
        content: wordsOf(message.content).replace(
          /^<skill name="([^"\n]*)" location="[^"\n]*">\n[\s\S]*?^<\/skill>$/gm,
          "[the skill $1]",
        ),
      };

/**
 * The account stands. Claude Code's session knows all that is in it, so when the conversation comes back to it, it is
 * told only what came after.
 */
export function accountStands(
  sessions: SavedSessions,
  conversation: number,
  account: UserMessage,
): void {
  const saved = sessions.of(conversation);
  if (saved === undefined || saved.inputs === 0) return;
  saved.inputs = 1;
  saved.last = markOf(account);
  delete saved.summary;
  delete saved.short;
  saved.beyond = true;
  sessions.write(saved);
}

/**
 * A summary was asked for. Where the record got one, or is short only because an account stands in it, the session goes on
 * from that as well: a new one begins with the next message. False where nothing got shorter.
 */
export function startsShorter(
  sessions: SavedSessions,
  conversation: number,
  summarized: boolean,
): boolean {
  const saved = sessions.of(conversation);
  if (saved === undefined || (!summarized && saved.beyond !== true))
    return summarized;
  // As one that was told nothing.
  saved.inputs = 0;
  delete saved.beyond;
  sessions.write(saved);
  return true;
}
