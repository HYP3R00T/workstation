// Review before the answer stands: when the hook is on, Durable's `onYield` sends a final answer back once with the
// owner's review prompt, so the agent checks it against the request and corrects it. An answer to the review itself
// stands, so it never loops. Each review is one more request. Durable's README, "Before an answer stands".
import {
  defineExtension,
  GenerationTask,
  hook,
} from "@earendil-works/pi-durable";
import { prompts } from "../prompts/registry.ts";

const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .map((block: { type?: string; text?: string }) =>
            block.type === "text" ? (block.text ?? "") : "",
          )
          .join("")
      : "";

/** The hook, on for a conversation while `enabled` says so; read at every answer. */
export function createReviewExtension(
  enabled: (conversationId: number) => boolean,
) {
  return defineExtension({
    name: "workstation-review",
    hooks: [
      hook(GenerationTask, {
        onYield: async (_answer, api, context) => {
          if (!enabled(Number(api.conversationId))) return undefined;
          const review = prompts.text("review.prompt").trim();
          if (review === "") return undefined;
          // The newest user message: when it is the review, this answer is the reviewed one.
          const { items } = await api.entries(
            { order: "descending" },
            50,
            undefined,
            context,
          );
          const lastUser = items.find(
            (entry) => entry.model?.[0]?.role === "user",
          );
          if (textOf(lastUser?.model?.[0]?.content).trim() === review)
            return undefined;
          return { kind: "continue", continue: review };
        },
      }),
    ],
  });
}
