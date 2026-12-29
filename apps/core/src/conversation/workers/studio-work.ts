// What came of the work a studio's buttons started. Each piece is a conversation of its own, so the project's
// coordinator would not hear of it. How the last answer there ended is kept with the conversation, and the
// coordinator's briefing names the newest ones: no turn of it starts for that.
import { OWN_WIDGET, type Provenance } from "@workstation/protocol";
import type { StudioAnswer } from "../coordinators/briefing.ts";
import { HostPart } from "../host/part.ts";
import { replaced } from "../workspace/edits.ts";
import { projectOf, type StoredConversation } from "../workspace/workspace.ts";

/** The most kept of an answer: its beginning, for one line. */
const KEPT = 300;

/** Whether a studio began this, not a widget, which writes to the conversation it was made in. */
export const fromStudio = ({ source }: Provenance): boolean =>
  source.kind === "studio" && source.id?.startsWith(OWN_WIDGET) !== true;

export class StudioWork extends HostPart {
  /** An answer ended: keeps how, when a studio opened the conversation or wrote in it. */
  async ended(
    id: number,
    failure: { reason: string } | undefined,
  ): Promise<void> {
    if (this.store.find(id)?.ofStudio === undefined) return;
    const how =
      failure === undefined
        ? "answered"
        : failure.reason === "aborted"
          ? "stopped"
          : "failed";
    const text = how === "answered" ? await this.#lastWords(id) : "";
    await this.store.change(async (state) => {
      const stored = this.store.find(id, state);
      if (stored?.ofStudio === undefined) return { state, result: undefined };
      const answer: StudioAnswer = { at: Date.now(), how, text };
      return {
        state: {
          ...state,
          conversations: replaced(state.conversations, id, {
            ...stored,
            ofStudio: { answer },
          }),
        },
        result: undefined,
      };
    });
  }

  async #lastWords(id: number): Promise<string> {
    const { items } = await this.host.channels.page(id, undefined, 20);
    const last = items.findLast((item) => item.kind === "assistant");
    return (last?.blocks ?? [])
      .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
      .join("\n")
      .trim()
      .slice(0, KEPT);
  }

  /** What ended in a project, for its coordinator's briefing. */
  endedIn(
    projectId: string,
  ): { id: number; title: string; answer: StudioAnswer }[] {
    const { state } = this.store;
    return state.conversations.flatMap((stored: StoredConversation) => {
      const answer = stored.ofStudio?.answer;
      return answer === undefined ||
        this.host.runs.busy.has(stored.id) ||
        projectOf(state, stored).project?.id !== projectId
        ? []
        : [{ id: stored.id, title: stored.title, answer }];
    });
  }
}
