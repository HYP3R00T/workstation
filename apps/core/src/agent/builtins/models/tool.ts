// The tools for the models an agent can use: `generate_image` draws a picture into a file, `decide` asks a decision
// model typed questions about some data (the background model where there is none), and `list_models` says which models
// there are. The first two use the model picked in Preferences › Models & providers unless the call names another.
import type { ExtraModelKind } from "@workstation/protocol";
import type {
  ClassifierQuestion,
  ImageContent,
} from "../../../models/engine/ai.ts";
import type { Context } from "../../../models/engine/chord-context.ts";
import type { JsonValue } from "../../../models/engine/chord-json.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionApi,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { arr, obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import type { BackgroundChoice } from "../../../models/providers/background.ts";
import {
  type Answer,
  decide as ask,
  chooseDecider,
} from "../../../models/providers/decisions.ts";
import type { ExtraModelChoice } from "../../../models/providers/extra-models.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";

const NOT_READY = "Core is still starting: try again in a moment";

/** What Core lends the tools: which models there are, and the owner's model picker. Set when Core starts. */
export const extraModels: {
  choice: ExtraModelChoice | undefined;
  picker: () => readonly string[];
  /** Why a conversation may not use a model now: a spending limit was reached. */
  refusal: (
    conversation: number,
    model: { provider: string; id: string },
  ) => Promise<string | undefined>;
  /** The model for Core's own small jobs, which decides when no account has a decision model. */
  background: BackgroundChoice["chosen"];
} = {
  choice: undefined,
  background: () => ({ missing: NOT_READY }),
  picker: () => [],
  refusal: async () => undefined,
};

function chosen<K extends ExtraModelKind>(kind: K, asked?: string) {
  return extraModels.choice?.chosen(kind, asked) ?? { missing: NOT_READY };
}

const ModelName = opt(
  str({
    description:
      "Another model than the usual one, by a name list_models gives. Leave out unless the task calls for it.",
  }),
);

const decider = (asked?: string) =>
  chooseDecider(extraModels.choice, extraModels.background, asked);

/** Why a tool cannot run now, or undefined when it can. */
const missingOf = (found: object) =>
  "missing" in found ? String(found.missing) : undefined;

const refusal = (why: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: why }],
  isError: true as const,
});

/** The picture formats models take and make, by the bytes a file starts with. */
const FORMATS: readonly { mimeType: string; ext: string; starts: string }[] = [
  { mimeType: "image/png", ext: "png", starts: "89504e47" },
  { mimeType: "image/jpeg", ext: "jpg", starts: "ffd8ff" },
  { mimeType: "image/webp", ext: "webp", starts: "52494646" },
  { mimeType: "image/gif", ext: "gif", starts: "47494638" },
];
const formatOf = (bytes: Uint8Array) => {
  const start = Buffer.from(bytes.subarray(0, 4)).toString("hex");
  return FORMATS.find((format) => start.startsWith(format.starts));
};
const MOST_REFERENCE_BYTES = 15 * 1024 * 1024;

/** The pictures at `paths` as a model takes them, or why one cannot be used. */
async function pictures(
  paths: readonly string[],
  env: ToolExecutionApi["env"],
  context: Context,
): Promise<ImageContent[] | string> {
  if (env === undefined) return "There is no folder to read pictures from.";
  const found: ImageContent[] = [];
  for (const path of paths) {
    const read = await env.readBinaryFile(path, context);
    if (!read.ok) return `Could not read ${path}.`;
    const format = formatOf(read.value);
    if (format === undefined)
      return `${path} is not a PNG, JPEG, WebP or GIF picture.`;
    if (read.value.byteLength > MOST_REFERENCE_BYTES)
      return `${path} is over 15 MB.`;
    found.push({
      type: "image",
      mimeType: format.mimeType,
      data: Buffer.from(read.value).toString("base64"),
    });
  }
  return found;
}

/**
 * Where picture `n` of an answer is saved: the path asked for, with the ending its format really has (a model asked
 * for a .png may answer with a JPEG), and a number from the second picture on.
 */
export function picturePath(path: string, ext: string, n: number): string {
  const dot = /\.(png|jpe?g|webp|gif)$/i.exec(path);
  const stem = dot === null ? path : path.slice(0, dot.index);
  const asked = dot?.[1]?.toLowerCase().replace("jpeg", "jpg");
  const ending = asked === ext ? path.slice(stem.length) : `.${ext}`;
  return `${stem}${n === 0 ? "" : `-${n + 1}`}${ending}`;
}

const generateImage = defineTool({
  name: "generate_image",
  deferred: true,
  description:
    "Draw a picture from a description, or change pictures you give it, and save it as a file. The owner sees it in the conversation and you see it in the result. Describe the subject, style, composition, colours and any exact words to show. For diagrams, icons or anything better written as SVG, HTML or code, write that instead. Each call costs money: draw one, look at it, then change it if needed.",
  parameters: obj({
    path: str({
      description:
        "Where to save it, such as outputs/lighthouse.png. A file already there is replaced.",
      minLength: 1,
    }),
    prompt: str({ description: "What to draw.", minLength: 1 }),
    from: opt(
      arr(str(), {
        description:
          "Paths of pictures to change or to use as references. Not every model takes them.",
        maxItems: 8,
      }),
    ),
    aspectRatio: opt(
      str({
        description: "Such as 1:1, 16:9 or 9:16. The model's own if absent.",
      }),
    ),
    size: opt(str({ description: "Such as 1K, 2K or 4K. Bigger costs more." })),
    model: ModelName,
  }),
  subject: ({ path }) => ({ path }),
  execute: async (args, api, context) => {
    const found = chosen("image", args.model);
    if ("missing" in found) return refusal(`${found.missing}.`);
    const { model } = found;
    const limit = await extraModels.refusal(Number(api.conversationId), model);
    if (limit !== undefined) return refusal(limit);
    const { env } = api;
    if (env === undefined) return refusal("There is no folder to save it in.");
    let references: ImageContent[] = [];
    if (args.from !== undefined && args.from.length > 0) {
      if (!model.input.includes("image"))
        return refusal(
          `${model.name} draws only from a description. Leave out from, or name a model that takes pictures (list_models says which).`,
        );
      const read = await pictures(args.from, env, context);
      if (typeof read === "string") return refusal(read);
      references = read;
    }
    const result = await api.models.generateImages(
      model,
      { input: [{ type: "text", text: args.prompt }, ...references] },
      {
        ...(args.aspectRatio === undefined
          ? {}
          : { aspectRatio: args.aspectRatio }),
        ...(args.size === undefined ? {} : { size: args.size }),
        ...(context.abortSignal === undefined
          ? {}
          : { signal: context.abortSignal }),
      },
    );
    // What was spent counts whether or not a picture came back.
    const usage = result.usage === undefined ? {} : { usage: result.usage };
    if (result.stopReason !== "stop")
      return {
        ...refusal(
          `${model.name} drew nothing: ${result.errorMessage ?? result.stopReason}`,
        ),
        ...usage,
      };
    const drawn = result.output.filter((block) => block.type === "image");
    const words = result.output
      .flatMap((block) => (block.type === "text" ? [block.text.trim()] : []))
      .filter((text) => text !== "")
      .join("\n");
    if (drawn.length === 0)
      return {
        ...refusal(
          `${model.name} answered without a picture${words === "" ? "." : `: ${words}`}`,
        ),
        ...usage,
      };
    const saved: string[] = [];
    for (const [n, picture] of drawn.entries()) {
      const bytes = Buffer.from(picture.data, "base64");
      const ext =
        formatOf(bytes)?.ext ?? picture.mimeType.split("/")[1] ?? "png";
      const path = picturePath(args.path, ext, n);
      const wrote = await env.writeFile(path, bytes, context);
      if (!wrote.ok)
        return {
          ...refusal(`Could not save ${path}: ${wrote.error.message}`),
          ...usage,
        };
      saved.push(path);
    }
    return {
      output: [
        {
          type: "text" as const,
          text: `Saved ${saved.join(", ")}, drawn by ${model.name}.${words === "" ? "" : `\n${words}`}`,
        },
        ...drawn,
      ],
      ...usage,
    };
  },
});

const percent = (share: number) => `${Math.round(share * 100)}%`;

const odds = (share: number | undefined, words = "") =>
  share === undefined ? "" : ` (${percent(share)}${words})`;

/** One answer as a line the agent reads: what was decided and, from a decision model, how sure it is. */
export function answerLine(id: string, answer: Answer): string {
  switch (answer.type) {
    case "choice": {
      const { choice, probabilities = {}, confidence } = answer;
      const others = Object.entries(probabilities)
        .filter(([label]) => label !== choice)
        .sort(([, a], [, b]) => b - a)
        .map(([label, share]) => `${label} ${percent(share)}`);
      return `${id}: ${choice}${odds(
        probabilities[choice] ?? confidence,
        others.length === 0 ? "" : `; ${others.join(", ")}`,
      )}`;
    }
    case "score":
      return `${id}: ${Number(answer.score.toFixed(2))}${odds(answer.confidence, " sure")}`;
    case "bool":
      return `${id}: ${answer.answer ? "yes" : "no"}${odds(answer.probability, " yes")}`;
  }
}

const Question = obj({
  id: str({ description: "A short name for the answer.", minLength: 1 }),
  kind: oneOf(["yes-no", "choice", "score"], {
    description:
      "yes-no: whether it is true. choice: one of the options. score: a place on a scale, whose steps are the options from lowest to highest, counted from 0.",
  }),
  ask: str({ description: "The question.", minLength: 1 }),
  options: opt(
    arr(
      obj({
        name: str({ minLength: 1 }),
        meaning: str({ description: "When this one is right.", minLength: 1 }),
      }),
      {
        description:
          "For choice and score: at least two. For yes-no: leave out, or say what yes and no mean.",
      },
    ),
  ),
});

/** The question as a decision model takes it, or what is wrong with it. */
export function toQuestion(question: {
  id: string;
  kind: "yes-no" | "choice" | "score";
  ask: string;
  options?: { name: string; meaning: string }[] | undefined;
}): ClassifierQuestion | string {
  const { id, kind, ask: instructions, options = [] } = question;
  if (kind === "yes-no") {
    const meaning = (name: string) =>
      options.find((option) => option.name.toLowerCase() === name)?.meaning;
    return {
      type: "bool",
      instructions,
      criteria: {
        true: meaning("yes") ?? "Yes, this is true.",
        false: meaning("no") ?? "No, this is not true.",
      },
    };
  }
  if (options.length < 2) return `${id}: give at least two options.`;
  if (kind === "score")
    return {
      type: "score",
      instructions,
      criteria: options.map(({ name, meaning }) => `${name}: ${meaning}`),
    };
  if (new Set(options.map(({ name }) => name)).size < options.length)
    return `${id}: two options have the same name.`;
  return {
    type: "choice",
    instructions,
    criteria: Object.fromEntries(
      options.map(({ name, meaning }) => [name, meaning]),
    ),
  };
}

export const decide = defineTool({
  name: "decide",
  deferred: true,
  description:
    "Ask a small, fast model typed questions about some text or data. A decision model says how sure it is of each answer; without one the owner's background model answers, without odds. Better and far cheaper than judging one by one yourself when many things need the same call: sorting, labelling, scoring, ranking, checking against a rule. In code mode, call it once per item in a loop: each answer comes back as data. It only reads what you give it: no files, tools or conversation. For hard reasoning decide yourself, and a decision that is the owner's stays the owner's.",
  parameters: obj({
    about: str({
      description:
        "The text or JSON to judge, with everything needed to answer.",
      minLength: 1,
    }),
    questions: arr(Question, { minItems: 1, maxItems: 20 }),
    images: opt(
      arr(str(), {
        description:
          "Paths of pictures to judge together with about. Not every model takes them.",
        maxItems: 8,
      }),
    ),
    model: ModelName,
  }),
  // What a script gets: by question, `choice` or `score` or `answer` (true for yes), and from a decision model how sure
  // it is; `by` names the model.
  structuredOutputSchema: { type: "object" } as const,
  replay: "safe",
  execute: async (args, api, context) => {
    const found = decider(args.model);
    if ("missing" in found) return refusal(`${found.missing}.`);
    const questions: Record<string, ClassifierQuestion> = {};
    for (const item of args.questions) {
      if (item.id in questions)
        return refusal(`Two questions are called ${item.id}.`);
      const question = toQuestion(item);
      if (typeof question === "string") return refusal(question);
      questions[item.id] = question;
    }
    let images: ImageContent[] = [];
    if (args.images !== undefined && args.images.length > 0) {
      const { model } = found;
      if (!model.input.includes("image"))
        return refusal(
          `${model.name} reads only text. Leave out images, or name a model that takes pictures (list_models says which).`,
        );
      const read = await pictures(args.images, api.env, context);
      if (typeof read === "string") return refusal(read);
      images = read;
    }
    const limit = await extraModels.refusal(
      Number(api.conversationId),
      found.model,
    );
    if (limit !== undefined) return refusal(limit);
    const result = await ask(api.models, found, {
      about: args.about,
      questions,
      images,
      signal: context.abortSignal,
    });
    const usage = result.usage === undefined ? {} : { usage: result.usage };
    if ("error" in result) return { ...refusal(result.error), ...usage };
    const { answers, by } = result;
    return {
      output: [
        {
          type: "text" as const,
          text: [
            ...Object.entries(answers).map(([id, answer]) =>
              answerLine(id, answer),
            ),
            `Answered by ${by}${found.kind === "decision" ? "" : ", the background model, which gives no odds"}.`,
          ].join("\n"),
        },
      ],
      structuredOutput: Object.fromEntries(
        Object.entries(answers).map(([id, answer]) => [id, { ...answer, by }]),
      ) as unknown as JsonValue,
      ...usage,
    };
  },
});

const MOST_LISTED = 40;
const price = (dollars: number) => `$${Number(dollars.toFixed(2))}`;

/** A model as a line the agent reads: its name to pass on, and what sets it apart. */
function modelLine(
  model: {
    provider: string;
    id: string;
    input: readonly string[];
    cost: { input: number; output: number };
    contextWindow?: number;
  },
  usual: boolean,
): string {
  const { input, output } = model.cost;
  return `- ${model.provider}/${model.id}: ${[
    ...(usual ? ["the usual one"] : []),
    ...(model.input.includes("image") ? ["takes pictures"] : []),
    ...(model.contextWindow === undefined
      ? []
      : [`${Math.round(model.contextWindow / 1000)}K context`]),
    ...(input + output > 0
      ? [`${price(input)} in, ${price(output)} out per million tokens`]
      : []),
  ].join(", ")}`;
}

const listModels = defineTool({
  name: "list_models",
  deferred: true,
  description:
    "The models you can use here, by what they do. chat: for a worker you start with the agent tool. image: for generate_image. decision: small models that only answer typed questions with odds, which makes them the cheapest and steadiest at decide. Prices are list prices; a subscription is not billed by them. Look here before building something that needs a model, or when the usual one does not fit.",
  parameters: obj({
    kind: oneOf(["chat", "image", "decision"]),
    find: opt(str({ description: "Only names with this in them." })),
  }),
  replay: "safe",
  execute: async ({ kind, find = "" }, api) => {
    let models: readonly Parameters<typeof modelLine>[0][];
    let usual: string | undefined;
    if (kind === "chat") {
      const picker = extraModels.picker();
      const available = await api.models.getAvailable();
      // The owner's picker first: those are the ones they work with.
      const rank = (model: { provider: string; id: string }) => {
        const at = picker.indexOf(`${model.provider}/${model.id}`);
        return at < 0 ? picker.length : at;
      };
      models = [...available].sort((a, b) => rank(a) - rank(b));
      if (find === "" && picker.length > 0)
        models = models.filter((model) => rank(model) < picker.length);
    } else {
      models = extraModels.choice?.reachable(kind) ?? [];
      const found = chosen(kind);
      if (models.length === 0 && "missing" in found)
        return refusal(`${found.missing}.`);
      if ("model" in found) usual = `${found.model.provider}/${found.model.id}`;
    }
    const matches = models.filter((model) =>
      `${model.provider}/${model.id}`.includes(find.toLowerCase()),
    );
    const more = matches.length - MOST_LISTED;
    const lines = matches
      .slice(0, MOST_LISTED)
      .map((model) =>
        modelLine(model, `${model.provider}/${model.id}` === usual),
      );
    return {
      output: [
        {
          type: "text" as const,
          text:
            lines.length === 0
              ? "No model matches."
              : `${lines.join("\n")}${more > 0 ? `\n${more} more: narrow it with find.` : ""}`,
        },
      ],
    };
  },
});

export function modelsGroup(): ToolGroupEntry {
  return {
    id: "models",
    name: "Models",
    description: "See which chat, image and decision models can be used.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: listModels.name,
        label: "List models",
        description: "List the models by what they do, with their prices.",
        enabledByDefault: true,
        card: {
          use: "Choosing a model for an agent, a picture or a decision.",
          avoid: "Your own model, which the person chooses.",
          with: ["agent", "decide", "generate_image"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-models",
      tools: [listModels],
    }),
    registrations: [listModels],
  };
}

export function imagesGroup(): ToolGroupEntry {
  return {
    id: "images",
    name: "Images",
    description: "Draw pictures, or change ones you have, and save them.",
    kind: "builtin",
    needsFolder: true,
    blockedBy: () => missingOf(chosen("image")),
    tools: [
      {
        name: generateImage.name,
        label: "Draw a picture",
        description: "Make or change a picture with an image model.",
        enabledByDefault: true,
        card: {
          use: "A photo, illustration or texture.",
          avoid: "Diagrams, icons and charts, which code draws better.",
          with: ["list_models"],
        },
      },
    ],
    changes: { [generateImage.name]: "folder" },
    extension: defineExtension({
      name: "workstation-images",
      tools: [generateImage],
    }),
    registrations: [generateImage],
  };
}

export function decisionsGroup(): ToolGroupEntry {
  return {
    id: "decisions",
    name: "Decisions",
    description: "Sort, label, score or check things with a small, fast model.",
    kind: "builtin",
    needsFolder: false,
    blockedBy: () => missingOf(decider()),
    tools: [
      {
        name: decide.name,
        label: "Decide",
        description: "Answer typed questions about some data, with odds.",
        enabledByDefault: true,
        card: {
          use: "The same small judgement on many items.",
          avoid: "One judgement you can make yourself.",
          with: ["codemode"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-decisions",
      tools: [decide],
    }),
    registrations: [decide],
  };
}
