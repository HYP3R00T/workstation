import { prompts } from "../../prompts/registry.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { replaced } from "../edits.ts";
import { titleFrom } from "../workspace.ts";
import { HostPart } from "./part.ts";

/** How much of the first message is read for a title: enough to know the subject, and cheap. */
const TITLE_INPUT_CHARS = 1500;

export class BackgroundModel extends HostPart {
  /** Asks the background model one question and returns its text. */
  async askBackground(
    system: string,
    text: string,
    limits = { maxTokens: 2000, timeout: 120_000 },
  ): Promise<string> {
    const chosen = this.env.background();
    if ("missing" in chosen)
      throw new WorkspaceError(409, `${chosen.missing}.`);
    const answer = await this.env.models.completeSimple(
      chosen.model,
      {
        systemPrompt: system,
        messages: [{ role: "user", content: text, timestamp: Date.now() }],
      },
      {
        maxTokens: limits.maxTokens,
        signal: AbortSignal.timeout(limits.timeout),
      },
    );
    if (answer.stopReason === "error")
      throw new WorkspaceError(
        502,
        `The background model failed: ${answer.errorMessage ?? "no reason given"}`,
      );
    return answer.content
      .map((part) => (part.type === "text" ? part.text : ""))
      .join("");
  }

  /**
   * Asks the background model, when there is one, for a better title than the first message's start. It runs after the
   * message is sent and never holds it up; the title changes only if nobody renamed the conversation meanwhile.
   */
  async nameWithModel(id: number, text: string, first: string): Promise<void> {
    if ("missing" in this.env.background()) return;
    try {
      const said = (
        await this.askBackground(
          prompts.text("title.prompt"),
          text.slice(0, TITLE_INPUT_CHARS),
          // Enough for a model that thinks before it answers.
          { maxTokens: 500, timeout: 30_000 },
        )
      )
        .split("\n")
        .find((line) => line.trim() !== "");
      const title =
        said === undefined
          ? undefined
          : titleFrom(said.replace(/^["'“”‘’*#\s]+|["'“”‘’*.\s]+$/g, ""));
      if (title === undefined || title === "") {
        this.env.log.warn("the background model gave no title");
        return;
      }
      await this.store.update(async (state) => {
        const stored = this.store.find(id, state);
        if (stored?.title !== first) return state;
        return {
          ...state,
          conversations: replaced(state.conversations, id, (item) => ({
            ...item,
            title,
          })),
        };
      });
    } catch (error) {
      this.env.log.warn("the background model could not name a conversation", {
        error,
      });
    }
  }
}
