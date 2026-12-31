// Schedules that tell the owner only when there is something: the last message of a run says so, or says what it found.
import type { Schedule } from "@workstation/protocol";
import {
  foundNothing,
  SAY_NOTHING_NEW,
} from "../../../base/shared/nothing-new.ts";

/** What the agent reads after the prompt of such a run. */
const HOW = `The person hears of this run only when there is something: say then in a few sentences what you found. ${SAY_NOTHING_NEW}`;

export const quietPrompt = (item: Schedule, prompt: string): string =>
  // The schedule of an agent that works for Athena says so itself.
  item.quiet !== true || prompt.includes(SAY_NOTHING_NEW)
    ? prompt
    : `${prompt}\n\n${HOW}`;

/**
 * Settles what came of these schedules' quiet runs in a conversation, from the answer that ended there; `answer` is
 * undefined for one that failed or was stopped. Returns the schedules that waited for it, with whether each said nothing.
 */
export function settle<T extends Schedule>(
  items: readonly T[],
  conversationId: number,
  answer: string | undefined,
): { item: T; nothing: boolean }[] {
  return items.flatMap((item) => {
    const open = (item.runs ?? []).filter(
      (run) => run.open === true && run.conversationId === conversationId,
    );
    if (open.length === 0) return [];
    const nothing = answer !== undefined && foundNothing(answer);
    for (const run of open) {
      delete run.open;
      if (nothing) run.nothing = true;
    }
    return [{ item, nothing }];
  });
}
