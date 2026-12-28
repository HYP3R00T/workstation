// What a provider says about its models when asked for its list, and which of them Pi's catalog does not have yet.
// Lists come in a few shapes: OpenAI's (nearly every other provider and every local server copies it, some adding what
// a model can do), Anthropic's and Google's.
import { type AnyModel, isModelType, type Model } from "../engine/ai.ts";
import { newer } from "./versions.ts";

export type Listed = {
  id: string;
  name?: string;
  contextWindow?: number;
  images?: boolean;
  reasoning?: boolean;
  tools?: boolean;
  /** Dollars per million tokens. */
  cost?: { input: number; output: number };
};

type Request = { url: string; headers: Record<string, string> };

/** How to ask for a list at `baseUrl`, by the API its chats use. */
export function listRequest(
  api: string,
  baseUrl: string,
  key: string | undefined,
): Request {
  const base = baseUrl.replace(/\/+$/, "");
  if (api === "anthropic-messages")
    return {
      url: `${base.endsWith("/v1") ? base : `${base}/v1`}/models?limit=1000`,
      headers: {
        "anthropic-version": "2023-06-01",
        ...(key === undefined ? {} : { "x-api-key": key }),
      },
    };
  if (api === "google-generative-ai")
    return {
      url: `${base}/models?pageSize=1000`,
      headers: key === undefined ? {} : { "x-goog-api-key": key },
    };
  return {
    url: `${base}/models`,
    headers: key === undefined ? {} : { authorization: `Bearer ${key}` },
  };
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
const has = (value: unknown, word: string): boolean | undefined =>
  Array.isArray(value) ? value.includes(word) : undefined;

export function readList(body: unknown): Listed[] {
  const { data, models } = record(body);
  const items = Array.isArray(data)
    ? data
    : Array.isArray(models)
      ? models
      : Array.isArray(body)
        ? body
        : [];
  return items.flatMap((value): Listed[] => {
    const item = record(value);
    const raw = item.id ?? item.name;
    if (typeof raw !== "string" || raw === "") return [];
    const name = item.display_name ?? item.displayName ?? item.name;
    const meta = record(item.meta);
    const pricing = record(item.pricing);
    const context = [
      item.context_length,
      item.max_model_len,
      item.context_window,
      item.max_context_length,
      meta.n_ctx,
      meta.n_ctx_train,
      item.max_input_tokens,
      item.inputTokenLimit,
    ].find((size) => typeof size === "number" && size > 0) as
      | number
      | undefined;
    const images = has(
      record(item.architecture).input_modalities ?? item.input_modalities,
      "image",
    );
    const input = Number(pricing.prompt);
    const output = Number(pricing.completion);
    const reasoning =
      has(item.supported_parameters, "reasoning") ??
      (typeof item.thinking === "boolean" ? item.thinking : undefined);
    const tools = has(item.supported_parameters, "tools");
    return [
      {
        id: raw.replace(/^models\//, ""),
        ...(typeof name === "string" && name !== raw ? { name } : {}),
        ...(context === undefined ? {} : { contextWindow: context }),
        ...(images === undefined ? {} : { images }),
        ...(reasoning === undefined ? {} : { reasoning }),
        ...(tools === undefined ? {} : { tools }),
        ...(pricing.prompt === undefined || !(input >= 0) || !(output >= 0)
          ? {}
          : { cost: { input: input * 1e6, output: output * 1e6 } }),
      },
    ];
  });
}

const DATED = /\d{8}|\d{4}-\d{2}-\d{2}/;
/** What an id says without its version: "gpt-6.2-sol" and "gpt-7-sol" are both "gpt-#-sol". */
const family = (id: string) => id.replace(/\d+([.-]\d+)*/g, "#");

/**
 * The listed models Pi's catalog lacks and Core can use: a newer version of a family the catalog has, which is taken
 * to work as the newest one there does, or one the list itself describes in full. The rest is left out, since nothing
 * says what it can do; a list also names models that do not chat at all.
 */
export function newModels(
  catalog: readonly AnyModel[],
  listed: readonly Listed[],
): Model<never>[] {
  const known = new Set(catalog.map((model) => model.id));
  const chat = catalog.filter((model) => isModelType(model, "chat"));
  return listed.flatMap((item) => {
    if (known.has(item.id)) return [];
    known.add(item.id);
    const sibling = chat
      .filter((model) => family(model.id) === family(item.id))
      .reduce<(typeof chat)[number] | undefined>(
        (best, model) =>
          best === undefined || newer(model.id, best.id) ? model : best,
        undefined,
      );
    const described =
      item.contextWindow !== undefined &&
      item.images !== undefined &&
      item.tools === true;
    const next =
      sibling !== undefined &&
      !DATED.test(item.id) &&
      newer(item.id, sibling.id);
    const like = next ? sibling : described ? chat[0] : undefined;
    if (like === undefined) return [];
    const contextWindow = item.contextWindow ?? like.contextWindow;
    // What only the sibling is known to have is left out for a model that is no sibling.
    const { thinkingLevelMap, compat, promptCache, ...rest } = like;
    return [
      {
        ...(next ? like : rest),
        id: item.id,
        name: item.name ?? item.id,
        contextWindow,
        maxTokens: Math.min(like.maxTokens, contextWindow),
        reasoning: item.reasoning ?? (next && like.reasoning),
        ...(item.images === undefined
          ? {}
          : { input: item.images ? ["text", "image"] : ["text"] }),
        ...(item.cost === undefined
          ? {}
          : { cost: { ...item.cost, cacheRead: 0, cacheWrite: 0 } }),
      } as Model<never>,
    ];
  });
}
