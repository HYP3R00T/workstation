// The model that writes the summary of a long conversation, where the owner chose one. Durable has no setting for it: it
// asks the conversation's own model through `completeSimple`, which it uses for nothing else, so that call is turned
// to the chosen model here. When that one cannot do it, the conversation's own does: a conversation that is full and
// gets no summary cannot go on.
import type { Models, Usage } from "../../models/engine/ai.ts";

type Options = {
  /** As provider/model; empty for the conversation's own. */
  chosen: () => string;
  /** Why this model may not be asked now, such as a spending limit. */
  refused: (model: {
    provider: string;
    id: string;
  }) => Promise<string | undefined>;
  /** What an attempt that gave no summary spent. */
  lost: (usage: Usage) => Promise<void>;
  warn: (why: string) => void;
};

/** Three characters a token is on the safe side: a request that does not fit is refused, and paid for by some. */
const tokensOf = (text: string) => Math.ceil(text.length / 3);

export function withSummaryModel(
  models: Models,
  { chosen, refused, lost, warn }: Options,
): Models {
  const complete: Models["completeSimple"] = async (own, asked, options) => {
    const ref = chosen();
    const slash = ref.indexOf("/");
    const model = models.getModel(ref.slice(0, slash), ref.slice(slash + 1));
    const usual = () => models.completeSimple(own, asked, options);
    if (
      model === undefined ||
      (model.provider === own.provider && model.id === own.id)
    )
      return usual();
    const maxTokens = Math.min(
      options?.maxTokens ?? Number.POSITIVE_INFINITY,
      model.maxTokens > 0 ? model.maxTokens : Number.POSITIVE_INFINITY,
    );
    const why =
      model.contextWindow > 0 &&
      tokensOf(JSON.stringify(asked.messages)) + maxTokens > model.contextWindow
        ? "the conversation is too long for it"
        : await refused(model);
    if (why !== undefined) {
      warn(`${ref} did not write a summary: ${why}`);
      return usual();
    }
    const { reasoning, ...rest } = options ?? {};
    const answer = await models.completeSimple(model, asked, {
      ...rest,
      maxTokens,
      ...(model.reasoning && reasoning !== undefined ? { reasoning } : {}),
    });
    if (
      answer.stopReason === "stop" &&
      answer.content.some((part) => part.type === "text" && part.text.trim())
    )
      return answer;
    if (options?.signal?.aborted === true) return answer;
    warn(
      `${ref} did not write a summary: ${answer.errorMessage ?? answer.stopReason}`,
    );
    await lost(answer.usage);
    return usual();
  };
  return new Proxy(models, {
    get: (target, name) => {
      if (name === "completeSimple") return complete;
      const value: unknown = Reflect.get(target, name, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
