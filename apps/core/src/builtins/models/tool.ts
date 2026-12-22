// The tools for models that do not chat: `generate_image` draws a picture into a file, and `decide` asks a decision
// model typed questions about some data. Each uses the model picked in Preferences › Tools, and neither is offered
// until an account that has such a model is connected.
import type { ExtraModelKind } from "@workstation/protocol";
import type {
  ClassifierAnswer,
  ClassifierQuestion,
  ImageContent,
} from "../../engine/ai.ts";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
} from "../../engine/durable.ts";
import { arr, obj, oneOf, opt, str } from "../../engine/schema.ts";
import type { ExtraModelChoice } from "../../providers/extra-models.ts";
import type { ToolGroupEntry } from "../../tools/catalog.ts";

/** What Core lends the tools: which models there are. Set when Core starts. */
export const extraModels: { choice: ExtraModelChoice | undefined } = {
  choice: undefined,
};

const NOT_READY = "Core is still starting: try again in a moment";

function chosen<K extends ExtraModelKind>(kind: K) {
  return extraModels.choice?.chosen(kind) ?? { missing: NOT_READY };
}

/** Why a group's tools cannot run now, or undefined when they can. */
const blockedBy = (kind: ExtraModelKind) => () => {
  const found = chosen(kind);
  return "missing" in found ? found.missing : undefined;
};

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

export const generateImage = defineTool({
  name: "generate_image",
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
  }),
  subject: ({ path }) => ({ path }),
  execute: async (args, api, context) => {
    const found = chosen("image");
    if ("missing" in found) return refusal(`${found.missing}.`);
    const { model } = found;
    const { env } = api;
    if (env === undefined) return refusal("There is no folder to save it in.");
    const references: ImageContent[] = [];
    if (args.from !== undefined && args.from.length > 0) {
      if (!model.input.includes("image"))
        return refusal(
          `${model.name} draws only from a description. Leave out from, or ask the owner to pick another image model in Preferences, Tools.`,
        );
      for (const path of args.from) {
        const read = await env.readBinaryFile(path, context);
        if (!read.ok) return refusal(`Could not read ${path}.`);
        const format = formatOf(read.value);
        if (format === undefined)
          return refusal(`${path} is not a PNG, JPEG, WebP or GIF picture.`);
        if (read.value.byteLength > MOST_REFERENCE_BYTES)
          return refusal(`${path} is over 15 MB.`);
        references.push({
          type: "image",
          mimeType: format.mimeType,
          data: Buffer.from(read.value).toString("base64"),
        });
      }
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
    const pictures = result.output.filter((block) => block.type === "image");
    const words = result.output
      .flatMap((block) => (block.type === "text" ? [block.text.trim()] : []))
      .filter((text) => text !== "")
      .join("\n");
    if (pictures.length === 0)
      return {
        ...refusal(
          `${model.name} answered without a picture${words === "" ? "." : `: ${words}`}`,
        ),
        ...usage,
      };
    const saved: string[] = [];
    for (const [n, picture] of pictures.entries()) {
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
        ...pictures,
      ],
      ...usage,
    };
  },
});

const percent = (share: number) => `${Math.round(share * 100)}%`;

/** One answer as a line the agent reads: what was decided and how sure the model is. */
export function answerLine(id: string, answer: ClassifierAnswer): string {
  switch (answer.type) {
    case "choice": {
      const others = Object.entries(answer.probabilities)
        .filter(([label]) => label !== answer.choice)
        .sort(([, a], [, b]) => b - a)
        .map(([label, share]) => `${label} ${percent(share)}`);
      const share = answer.probabilities[answer.choice] ?? answer.confidence;
      return `${id}: ${answer.choice} (${percent(share)}${others.length === 0 ? "" : `; ${others.join(", ")}`})`;
    }
    case "score":
      return `${id}: ${Number(answer.score.toFixed(2))} (${percent(answer.confidence)} sure)`;
    case "bool":
      return `${id}: ${answer.probability >= 0.5 ? "yes" : "no"} (${percent(answer.probability)} yes)`;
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
  description:
    "Ask a small, fast decision model typed questions about some text or data, and get each answer with how sure it is. Good for sorting, labelling, scoring or checking many things the same way, cheaply. It only reads what you give it: no files, tools or conversation. For hard reasoning decide yourself, and a decision that is the owner's stays the owner's.",
  parameters: obj({
    about: str({
      description:
        "The text or JSON to judge, with everything needed to answer.",
      minLength: 1,
    }),
    questions: arr(Question, { minItems: 1, maxItems: 20 }),
  }),
  replay: "safe",
  execute: async (args, api, context) => {
    const found = chosen("decision");
    if ("missing" in found) return refusal(`${found.missing}.`);
    const { model } = found;
    const questions: Record<string, ClassifierQuestion> = {};
    for (const item of args.questions) {
      if (item.id in questions)
        return refusal(`Two questions are called ${item.id}.`);
      const question = toQuestion(item);
      if (typeof question === "string") return refusal(question);
      questions[item.id] = question;
    }
    const result = await api.models.classify(
      model,
      { state: { about: args.about }, questions },
      context.abortSignal === undefined ? {} : { signal: context.abortSignal },
    );
    const usage = result.usage === undefined ? {} : { usage: result.usage };
    if (result.stopReason !== "stop")
      return {
        ...refusal(
          `${model.name} did not answer: ${result.errorMessage ?? result.stopReason}`,
        ),
        ...usage,
      };
    return {
      output: [
        {
          type: "text" as const,
          text: Object.entries(result.answers)
            .map(([id, answer]) => answerLine(id, answer))
            .join("\n"),
        },
      ],
      ...usage,
    };
  },
});

export function imagesGroup(): ToolGroupEntry {
  return {
    id: "images",
    name: "Images",
    description: "Draw pictures, or change ones you have, and save them.",
    kind: "builtin",
    needsFolder: true,
    blockedBy: blockedBy("image"),
    tools: [
      {
        name: generateImage.name,
        label: "Draw a picture",
        description: "Make or change a picture with an image model.",
        enabledByDefault: true,
      },
    ],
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
    description:
      "Sort, label, score or check things with a small, fast decision model.",
    kind: "builtin",
    needsFolder: false,
    blockedBy: blockedBy("decision"),
    tools: [
      {
        name: decide.name,
        label: "Decide",
        description: "Answer typed questions about some data, with odds.",
        enabledByDefault: true,
      },
    ],
    extension: defineExtension({
      name: "workstation-decisions",
      tools: [decide],
    }),
    registrations: [decide],
  };
}
