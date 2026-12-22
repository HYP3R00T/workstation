import { prompts } from "../../prompts/registry.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { replaced } from "../edits.ts";
import { titleFrom } from "../workspace.ts";
import { HostPart } from "./part.ts";

/** How much of the first message the title model reads: enough to know the subject, and cheap. */
export const TITLE_INPUT_CHARS = 1500;

export class BackgroundModel extends HostPart {
  /** The owner's cheap background model (Preferences, Conversation titles), or undefined when none is chosen. */
  backgroundModel() {
    const ref = this.env.titleModel().trim();
    const slash = ref.indexOf("/");
    if (slash <= 0) return undefined;
    return this.env.models.getModel(ref.slice(0, slash), ref.slice(slash + 1));
  }

  /** Asks the background model one question and returns its text. */
  async askBackground(
    system: string,
    text: string,
    limits = { maxTokens: 2000, timeout: 120_000 },
  ): Promise<string> {
    const model = this.backgroundModel();
    if (model === undefined)
      throw new WorkspaceError(
        409,
        "Choose a background model first: Preferences, Models, Conversation titles.",
      );
    const answer = await this.env.models.completeSimple(
      model,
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
   * Asks the title model, when one is set, for a better title than the first message's start. It runs after the
   * message is sent and never holds it up; the title changes only if nobody renamed the conversation meanwhile.
   */
  async nameWithModel(id: number, text: string, first: string): Promise<void> {
    if (this.env.titleModel().trim() === "") return;
    try {
      const said = (
        await this.askBackground(
          prompts.text("title.prompt"),
          text.slice(0, TITLE_INPUT_CHARS),
          { maxTokens: 40, timeout: 30_000 },
        )
      )
        .split("\n")
        .find((line) => line.trim() !== "");
      const title =
        said === undefined
          ? undefined
          : titleFrom(said.replace(/^["'“”‘’*#\s]+|["'“”‘’*.\s]+$/g, ""));
      if (title === undefined || title === "") {
        this.env.log.warn("the title model gave no title");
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
      this.env.log.warn("the title model failed", { error });
    }
  }
}
