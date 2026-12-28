// Decisions: typed questions about some data, answered by a model. A decision model answers with odds. Without one, the
// background model is asked for the same answers in a fixed shape, and gives no odds: it has none to give.
import { prompts } from "../../base/prompts/registry.ts";
import type {
  ClassifierQuestion,
  ImageContent,
  Models,
  Usage,
} from "../engine/ai.ts";
import type { BackgroundChoice } from "./background.ts";
import type { ExtraModelChoice } from "./extra-models.ts";

export type Question = ClassifierQuestion;

export type Answer =
  | {
      type: "choice";
      choice: string;
      probabilities?: Record<string, number>;
      confidence?: number;
    }
  /** A place on the question's scale, counted from 0. */
  | { type: "score"; score: number; confidence?: number }
  /** `probability` is of yes. */
  | { type: "bool"; answer: boolean; probability?: number };

export type Asked = {
  about: string;
  questions: Readonly<Record<string, Question>>;
  /** Only for a model whose `input` has pictures. */
  images?: readonly ImageContent[];
  signal?: AbortSignal | undefined;
};

export type Decided = {
  /** The model that answered, as provider/model. */
  by: string;
  usage?: Usage;
} & ({ answers: Record<string, Answer> } | { error: string });

type DecisionModel = Extract<
  ReturnType<typeof ExtraModelChoice.prototype.chosen<"decision">>,
  { model: unknown }
>["model"];
type ChatModel = Extract<
  ReturnType<BackgroundChoice["chosen"]>,
  { model: unknown }
>["model"];
/** Who answers: a decision model, or the background model in its place. */
export type Decider =
  | { kind: "decision"; model: DecisionModel }
  | { kind: "background"; model: ChatModel };

/** The decision model when there is one, else the background model, else why there is neither. */
export function chooseDecider(
  extras: Pick<ExtraModelChoice, "chosen"> | undefined,
  background: BackgroundChoice["chosen"],
  asked?: string,
): Decider | { missing: string } {
  const decision = extras?.chosen("decision", asked) ?? {
    missing: "There is no decision model",
  };
  if ("model" in decision) return { kind: "decision", model: decision.model };
  // A model asked for by name is not replaced by another.
  if (asked !== undefined && asked.trim() !== "") return decision;
  const other = background();
  return "model" in other
    ? { kind: "background", model: other.model }
    : decision;
}

export async function decide(
  models: Pick<Models, "classify" | "completeSimple">,
  decider: Decider,
  asked: Asked,
): Promise<Decided> {
  const by = `${decider.model.provider}/${decider.model.id}`;
  return {
    by,
    ...(decider.kind === "decision"
      ? await classified(models, decider.model, asked)
      : await completed(models, decider.model, asked)),
  };
}

type Result =
  | Omit<Extract<Decided, { error: string }>, "by">
  | {
      answers: Record<string, Answer>;
      usage?: Usage;
    };

async function classified(
  models: Pick<Models, "classify">,
  model: DecisionModel,
  { about, questions, images = [], signal }: Asked,
): Promise<Result> {
  const result = await models.classify(
    model,
    {
      state: { about },
      ...(images.length === 0 ? {} : { images: [...images] }),
      questions: { ...questions },
    },
    signal === undefined ? {} : { signal },
  );
  const usage = result.usage === undefined ? {} : { usage: result.usage };
  if (result.stopReason !== "stop")
    return {
      error: `${model.name} did not answer: ${result.errorMessage ?? result.stopReason}`,
      ...usage,
    };
  return {
    answers: Object.fromEntries(
      Object.entries(result.answers).map(([id, answer]) => [
        id,
        answer.type === "bool"
          ? { ...answer, answer: answer.probability >= 0.5 }
          : answer,
      ]),
    ),
    ...usage,
  };
}

/** What the background model may answer to a question, in words. */
function shape(question: Question): string {
  if (question.type === "bool")
    return `"yes" (${question.criteria.true}) or "no" (${question.criteria.false})`;
  if (question.type === "score")
    return `a number from 0 to ${question.criteria.length - 1}, on this scale: ${question.criteria.map((step, at) => `${at} = ${step}`).join("; ")}`;
  return `one of ${Object.entries(question.criteria)
    .map(([name, meaning]) => `${JSON.stringify(name)} (${meaning})`)
    .join(", ")}`;
}

/** The answer in what the model wrote for a question, or undefined when it is not one of those allowed. */
function readAnswer(question: Question, said: unknown): Answer | undefined {
  if (question.type === "score") {
    const score = typeof said === "string" ? Number(said) : said;
    return typeof score === "number" &&
      said !== "" &&
      score >= 0 &&
      score <= question.criteria.length - 1
      ? { type: "score", score }
      : undefined;
  }
  if (question.type === "choice")
    return typeof said === "string" && Object.hasOwn(question.criteria, said)
      ? { type: "choice", choice: said }
      : undefined;
  const word = String(said).toLowerCase();
  if (word === "yes" || word === "true") return { type: "bool", answer: true };
  if (word === "no" || word === "false") return { type: "bool", answer: false };
  return undefined;
}

/** Every answer in the model's text, or undefined when one is missing or not allowed. */
export function readAnswers(
  questions: Asked["questions"],
  text: string,
): Record<string, Answer> | undefined {
  let said: unknown;
  try {
    said = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    return undefined;
  }
  const answers: Record<string, Answer> = {};
  for (const [id, question] of Object.entries(questions)) {
    const answer = readAnswer(
      question,
      (said as Record<string, unknown> | null)?.[id],
    );
    if (answer === undefined) return undefined;
    answers[id] = answer;
  }
  return answers;
}

async function completed(
  models: Pick<Models, "completeSimple">,
  model: ChatModel,
  { about, questions, images = [], signal }: Asked,
): Promise<Result> {
  const result = await models.completeSimple(
    model,
    {
      systemPrompt: [
        prompts.text("decision.fallback"),
        ...Object.entries(questions).map(
          ([id, question]) =>
            `${JSON.stringify(id)}: ${question.instructions} Answer ${shape(question)}.`,
        ),
      ].join("\n"),
      messages: [
        {
          role: "user",
          content: [{ type: "text", text: about }, ...images],
          timestamp: Date.now(),
        },
      ],
    },
    { maxTokens: 2000, ...(signal === undefined ? {} : { signal }) },
  );
  const { usage } = result;
  if (result.stopReason === "error" || result.stopReason === "aborted")
    return {
      error: `${model.name} did not answer: ${result.errorMessage ?? result.stopReason}`,
      usage,
    };
  const answers = readAnswers(
    questions,
    result.content
      .map((part) => (part.type === "text" ? part.text : ""))
      .join(""),
  );
  return answers === undefined
    ? {
        error: `${model.name} did not answer in the shape it was asked for.`,
        usage,
      }
    : { answers, usage };
}
