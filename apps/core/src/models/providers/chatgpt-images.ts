// Pictures with a ChatGPT sign-in: the image model OpenAI's Codex uses, on the "OpenAI Codex" provider, which pi has
// chat models for only. The request is the one Codex itself sends (codex-rs/codex-api/src/images.rs). It counts against
// the plan's limits, so it has no price here. When pi brings such a model itself, this file goes.
import type {
  AnyModel,
  AssistantImages,
  ImageModel,
  ImagesContext,
  ImagesOptions,
  Provider,
} from "../engine/ai.ts";

export const CHATGPT_IMAGES = "gpt-image-2";
const API = "chatgpt-images";
const MOST_PICTURES = 5;
/** What the model takes: sides that divide by 16, at most this long and this many pixels in all. */
const LONGEST = 3840;
const MOST_PIXELS = 3840 * 2160;
const LONG_SIDE: Record<string, number> = {
  "1K": 1024,
  "2K": 2048,
  "4K": 3840,
};

/** The size as the model takes it, from a shape such as 16:9 and a size such as 2K; or what is wrong with them. */
export function pixels(
  aspectRatio?: string,
  size?: string,
): { size: string } | { wrong: string } {
  if (size !== undefined && /^\d+x\d+$/.test(size)) return { size };
  if (aspectRatio === undefined && size === undefined) return { size: "auto" };
  const [w = 0, h = 0] = (aspectRatio ?? "1:1").split(":").map(Number);
  if (!(w > 0 && h > 0) || Math.max(w / h, h / w) > 3)
    return { wrong: "The shape must be between 3:1 and 1:3, such as 16:9." };
  // Without a size, one side of about 1024 as the model's own shapes have.
  const long =
    size === undefined
      ? 1024 * Math.max(w / h, h / w)
      : LONG_SIDE[size.toUpperCase()];
  if (long === undefined) return { wrong: "The size must be 1K, 2K or 4K." };
  const scale = Math.min(
    Math.min(long, LONGEST) / Math.max(w, h),
    Math.sqrt(MOST_PIXELS / (w * h)),
  );
  const side = (part: number) =>
    Math.max(16, Math.floor((part * scale) / 16) * 16);
  return { size: `${side(w)}x${side(h)}` };
}

/** The account a ChatGPT sign-in belongs to, which its token names. */
function accountIn(token: string): string | undefined {
  try {
    const claims = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
    ) as Record<string, { chatgpt_account_id?: unknown } | undefined>;
    const id = claims["https://api.openai.com/auth"]?.chatgpt_account_id;
    return typeof id === "string" ? id : undefined;
  } catch {
    return undefined;
  }
}

/** What a refused request says, in the owner's words where it is their limit. */
async function refusalOf(response: Response): Promise<string> {
  const text = await response.text();
  let error: { message?: unknown; resets_at?: unknown } = {};
  try {
    error = (JSON.parse(text) as { error?: typeof error }).error ?? {};
  } catch {
    // Not JSON: its status says it.
  }
  if (response.status === 429) {
    const minutes =
      typeof error.resets_at === "number"
        ? Math.max(
            0,
            Math.round((error.resets_at * 1000 - Date.now()) / 60_000),
          )
        : undefined;
    return `The ChatGPT plan's limit is reached.${minutes === undefined ? "" : ` Try again in about ${minutes} minutes.`}`;
  }
  if (response.status === 401)
    return "ChatGPT did not accept the sign-in: sign in again in Preferences, Models & providers.";
  return typeof error.message === "string"
    ? error.message
    : `ChatGPT answered ${response.status}.`;
}

async function draw(
  model: ImageModel<string>,
  context: ImagesContext,
  options: ImagesOptions = {},
): Promise<AssistantImages["output"]> {
  const token = options.apiKey;
  const account = token === undefined ? undefined : accountIn(token);
  if (token === undefined || account === undefined)
    throw new Error("Sign in to OpenAI Codex first.");
  const prompt = context.input
    .flatMap((item) => (item.type === "text" ? [item.text] : []))
    .join("\n\n");
  const images = context.input.flatMap((item) =>
    item.type === "image"
      ? [{ image_url: `data:${item.mimeType};base64,${item.data}` }]
      : [],
  );
  if (images.length > MOST_PICTURES)
    throw new Error(`It takes at most ${MOST_PICTURES} pictures.`);
  const asked = pixels(options.aspectRatio, options.size);
  if ("wrong" in asked) throw new Error(asked.wrong);
  const response = await (options.fetch ?? fetch)(
    `${model.baseUrl}/codex/images/${images.length > 0 ? "edits" : "generations"}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        // As pi names itself on its chat requests there.
        originator: "pi",
        authorization: `Bearer ${token}`,
        "chatgpt-account-id": account,
      },
      body: JSON.stringify({
        model: model.id,
        prompt,
        ...(images.length > 0 ? { images } : {}),
        background: "auto",
        quality: "auto",
        size: asked.size,
      }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    },
  );
  if (!response.ok) throw new Error(await refusalOf(response));
  const { data = [] } = (await response.json()) as {
    data?: { b64_json?: unknown }[];
  };
  const drawn = data.flatMap(({ b64_json: made }) =>
    typeof made === "string" && made !== ""
      ? [{ type: "image" as const, mimeType: "image/png", data: made }]
      : [],
  );
  if (drawn.length === 0)
    throw new Error("ChatGPT answered without a picture.");
  return drawn;
}

/** Pi's ChatGPT provider with the image model beside its chat models. */
export function withChatgptImages(codex: Provider): Provider {
  const model: ImageModel<string> = {
    type: "image",
    id: CHATGPT_IMAGES,
    name: "GPT Image 2 (ChatGPT)",
    api: API,
    provider: codex.id,
    baseUrl: codex.baseUrl ?? "https://chatgpt.com/backend-api",
    input: ["text", "image"],
    output: ["image"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  };
  let from: readonly AnyModel[] | undefined;
  let all: readonly AnyModel[] = [];
  return {
    ...codex,
    imageApis: [...(codex.imageApis ?? []), API],
    // One list for one of pi's, as it is compared by identity.
    getAllModels: () => {
      const theirs = codex.getAllModels?.() ?? codex.getModels();
      if (theirs !== from) {
        from = theirs;
        all = [...theirs, model];
      }
      return all;
    },
    generateImages: async (asked, context, options) => {
      if (asked.api !== API && codex.generateImages !== undefined)
        return codex.generateImages(asked, context, options);
      const answer = {
        api: asked.api,
        provider: asked.provider,
        model: asked.id,
        timestamp: Date.now(),
      };
      try {
        const output = await draw(asked, context, options);
        return { ...answer, output, stopReason: "stop" };
      } catch (error) {
        return {
          ...answer,
          output: [],
          stopReason: options?.signal?.aborted ? "aborted" : "error",
          errorMessage: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };
}
