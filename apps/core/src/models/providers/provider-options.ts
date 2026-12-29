// The model picker's provider controls, applied to the request body pi-ai builds: the Fast switch asks OpenAI for
// priority processing (`service_tier: "priority"`) on an OpenAI API key or ChatGPT sign-in, and Answer length sets a ChatGPT
// (Codex) sign-in's text verbosity. Every other provider's body is left as it is, so a switch can never break one.

import { type AnswerLength, baseProvider } from "@workstation/protocol";
import { defineExtension, GenerationTask, hook } from "../engine/durable.ts";

/** The model picker's provider controls, where set. */
export type ModelOptionValues = { fast?: boolean; answerLength?: AnswerLength };

/**
 * The providers and request APIs the Fast switch applies to: OpenAI's own, by API key or ChatGPT sign-in. Other
 * providers speak the same Responses API (GitHub Copilot, xAI, Azure, OpenCode, gateways) without promising
 * `service_tier`, so they are left out by provider, not by API.
 */
const FAST = new Set([
  "openai/openai-responses",
  "openai-codex/openai-codex-responses",
]);
/** The provider and request API Answer length applies to: a ChatGPT (Codex) sign-in. */
const LENGTH = "openai-codex/openai-codex-responses";

type ModelLike = {
  provider: string;
  api: string;
  id?: string;
  input?: readonly string[];
};

/** Which of the model picker's provider controls a model really has. */
export function controlsFor(model: ModelLike | undefined): {
  fast: boolean;
  answerLength: boolean;
  images: boolean;
} {
  const key =
    model === undefined ? "" : `${baseProvider(model.provider)}/${model.api}`;
  return {
    fast: FAST.has(key),
    answerLength: key === LENGTH,
    // Of a model nothing says so of, pictures are let through.
    images: model?.input?.includes("image") ?? true,
  };
}

/** The body with the conversation's controls applied, or undefined when nothing changes. */
export function withProviderOptions(
  model: ModelLike,
  payload: unknown,
  options: ModelOptionValues | undefined,
): unknown {
  if (options === undefined) return undefined;
  const has = controlsFor(model);
  if (typeof payload !== "object" || payload === null) return undefined;
  const body = payload as Record<string, unknown>;
  // The request went to another subscription's model (models/usage/subscriptions.ts), which has other controls.
  if (model.id !== undefined && body.model !== model.id) return undefined;
  let next: Record<string, unknown> | undefined;
  if (options.fast === true && has.fast)
    next = { ...body, service_tier: "priority" };
  if (options.answerLength !== undefined && has.answerLength) {
    const base = next ?? body;
    const text =
      typeof base.text === "object" && base.text !== null
        ? (base.text as Record<string, unknown>)
        : {};
    next = { ...base, text: { ...text, verbosity: options.answerLength } };
  }
  return next;
}

export function providerOptionsExtension(
  lookup: (conversationId: number) => ModelOptionValues | undefined,
) {
  return defineExtension({
    name: "workstation-provider-options",
    hooks: [
      hook(GenerationTask, {
        beforeProviderRequest: (request, api) => {
          const payload = withProviderOptions(
            request.model,
            request.payload,
            lookup(Number(api.conversationId)),
          );
          return payload === undefined ? undefined : { payload };
        },
      }),
    ],
  });
}
