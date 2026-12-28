import { prompts } from "../../base/prompts/registry.ts";
import { maskSecrets } from "../../base/secrets/store.ts";
import { messageOf } from "../../base/shared/errors.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { Usage as PiUsage } from "../../models/engine/ai.ts";
import {
  type ConversationId,
  recordUsage,
} from "../../models/engine/durable.ts";
import {
  type Answer,
  type Asked,
  chooseDecider,
  type Decided,
  type Decider,
  decide,
} from "../../models/providers/decisions.ts";
import { replaced } from "../workspace/edits.ts";
import { titleFrom } from "../workspace/workspace.ts";
import { context, HostPart } from "./part.ts";

/** How much of the first message is read for a title: enough to know the subject, and cheap. */
const TITLE_INPUT_CHARS = 1500;

/** What Core asks a model on its own for. */
export type BackgroundPurpose =
  | "titles"
  | "notes"
  | "learning"
  | "daily brief"
  | "decisions"
  /** The model chosen for summaries wrote none, and the conversation's own did it. */
  | "summaries"
  /** Dictation, reading aloud, and videos that were stopped. */
  | "media"
  /** A studio's Core part asked, by its name. */
  | { studio: string };

export class BackgroundModel extends HostPart {
  /**
   * Counts what a model Core asked on its own spent, on the conversation it was for (Athena's when none is given). Pi's
   * totals have models and tools: it goes with the tools, under what it was for, so Usage shows it by that name.
   */
  async record(
    purpose: BackgroundPurpose,
    usage: PiUsage | undefined,
    conversation = this.store.coordinatorId,
  ): Promise<void> {
    if (usage === undefined || usage.totalTokens + usage.cost.total === 0)
      return;
    await this.env.harness
      .commit(
        (tx) =>
          recordUsage(
            tx,
            conversation as ConversationId,
            "tools",
            `background: ${typeof purpose === "string" ? purpose : purpose.studio}`,
            usage,
          ),
        context,
      )
      .catch((error: unknown) =>
        this.env.log.warn("could not count a background call", { error }),
      );
  }

  /** Core's own small jobs are left out at a spending limit; a studio is told, and the Inbox names it. */
  #limit(
    model: { provider: string; id: string },
    purpose: BackgroundPurpose,
  ): Promise<string | undefined> {
    return this.host.spending.refusal(
      model,
      typeof purpose === "string" ? undefined : purpose,
    );
  }

  /** Asks the background model one question, or the learning model for what is learned, and returns its text. */
  async askBackground(
    purpose: BackgroundPurpose,
    conversation: number | undefined,
    system: string,
    text: string,
    limits = { maxTokens: 2000, timeout: 120_000 },
  ): Promise<string> {
    const chosen =
      purpose === "notes" || purpose === "learning"
        ? this.env.learner()
        : this.env.background();
    if ("missing" in chosen)
      throw new WorkspaceError(409, `${chosen.missing}.`);
    const limit = await this.#limit(chosen.model, purpose);
    if (limit !== undefined) throw new WorkspaceError(409, limit);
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
    // What was spent counts whether or not an answer came.
    await this.record(purpose, answer.usage, conversation);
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
   * Answers typed questions about some data for a part of Core itself, and counts what it cost: with a decision model
   * when there is one, else with the background model. What it cannot decide comes back as an error, never a guess.
   */
  async decide(
    conversation: number | undefined,
    asked: Asked,
    purpose: BackgroundPurpose = "decisions",
  ): Promise<Decided | { error: string }> {
    const decider = chooseDecider(this.env.decisions, this.env.background);
    if ("missing" in decider) return { error: decider.missing };
    return this.#decideWith(decider, conversation, asked, purpose);
  }

  /**
   * The answers of a decision model, for what words decide without one; undefined when there is none or it fails. With
   * `orBackground`, the background model answers where there is no decision model.
   */
  async judge(
    conversation: number | undefined,
    { about, ...asked }: Omit<Asked, "signal">,
    { orBackground = false } = {},
  ): Promise<Record<string, Answer> | undefined> {
    const decider = chooseDecider(this.env.decisions, this.env.background);
    if ("missing" in decider) return undefined;
    if (decider.kind === "background" && !orBackground) return undefined;
    const said = await this.#decideWith(
      decider,
      conversation,
      {
        ...asked,
        about: maskSecrets(about, this.env.secrets?.allValues() ?? {}),
        signal: AbortSignal.timeout(20_000),
      },
      "decisions",
    );
    if ("answers" in said) return said.answers;
    this.env.log.warn("no model judged it", {
      error: said.error,
    });
    return undefined;
  }

  async #decideWith(
    decider: Decider,
    conversation: number | undefined,
    asked: Asked,
    purpose: BackgroundPurpose,
  ): Promise<Decided | { error: string }> {
    const limit = await this.#limit(decider.model, purpose);
    if (limit !== undefined) return { error: limit };
    const decided = await decide(this.env.models, decider, asked).catch(
      (error: unknown) => ({ error: messageOf(error) }),
    );
    if ("usage" in decided)
      await this.record(purpose, decided.usage, conversation);
    return decided;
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
          "titles",
          id,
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
