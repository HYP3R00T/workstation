// A provider for tests and drills with an image model and two decision models and no chat model: it draws a one-pixel
// picture and answers every question the same way, inside the process.
import { createProvider, type Provider } from "../models/engine/ai.ts";
import { createFakeProvider } from "./fake-provider.ts";

/** A 1x1 red PNG. */
export const RED_DOT =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
export const FAKE_EXTRAS = "fake-extras";

const cost = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const spent = {
  input: 10,
  output: 20,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 30,
  cost: { input: 0.01, output: 0.02, cacheRead: 0, cacheWrite: 0, total: 0.03 },
};

/** `calls` gets every request's input, so a test can see what reached the model. */
export function createFakeExtras(
  calls: unknown[] = [],
  picture = RED_DOT,
): Provider {
  const base = {
    provider: FAKE_EXTRAS,
    baseUrl: "https://fake.invalid",
    cost,
  };
  return createProvider({
    id: FAKE_EXTRAS,
    name: "Fake pictures and decisions",
    auth: createFakeProvider().auth,
    models: [
      {
        ...base,
        type: "image",
        id: "painter",
        name: "Painter",
        api: "fake-images",
        input: ["text", "image"],
        output: ["image", "text"],
      },
      ...["decider:free", "decider"].map((id) => ({
        ...base,
        type: "classifier" as const,
        id,
        name: id,
        api: "fake-decisions",
        input: ["text" as const],
        contextWindow: 1000,
      })),
    ],
    images: {
      "fake-images": {
        generateImages: async (model, asked, options) => {
          calls.push({ asked, size: options?.size });
          const words = asked.input.find((block) => block.type === "text");
          const failed = words?.type === "text" && words.text === "fail";
          return {
            api: model.api,
            provider: model.provider,
            model: model.id,
            output: failed
              ? []
              : [{ type: "image", mimeType: "image/png", data: picture }],
            usage: spent,
            stopReason: failed ? "error" : "stop",
            ...(failed ? { errorMessage: "no paint left" } : {}),
            timestamp: Date.now(),
          };
        },
      },
    },
    classifiers: {
      "fake-decisions": {
        classify: async (model, asked) => {
          calls.push(asked);
          return {
            api: model.api,
            provider: model.provider,
            model: model.id,
            answers: Object.fromEntries(
              Object.entries(asked.questions).map(([id, question]) => {
                if (question.type === "bool")
                  return [id, { type: "bool", probability: 0.2 }];
                if (question.type === "score")
                  return [id, { type: "score", score: 1, confidence: 0.7 }];
                const labels = Object.keys(question.criteria);
                return [
                  id,
                  {
                    type: "choice",
                    choice: labels[0] ?? "",
                    confidence: 0.9,
                    probabilities: Object.fromEntries(
                      labels.map((label, n) => [label, n === 0 ? 0.9 : 0.1]),
                    ),
                  },
                ];
              }),
            ),
            usage: spent,
            stopReason: "stop",
            timestamp: Date.now(),
          };
        },
      },
    },
  });
}
