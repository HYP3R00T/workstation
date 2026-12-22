// OpenAI's decision models (GPT-6 Luna) take an OpenAI API key and refuse a ChatGPT sign-in, and a provider holds one
// credential. So they are also a provider of their own: a key added here sits beside the ChatGPT sign-in, which goes on
// answering chats. It is Pi's own OpenAI provider under another ID, so a decision model Pi adds shows up here too.
import { isModelType, type Provider } from "../engine/ai.ts";

export const OPENAI_DECISIONS = "openai-decisions";

export function openaiDecisions(openai: Provider): Provider {
  const { apiKey } = openai.auth;
  if (apiKey === undefined) throw new Error("OpenAI takes no API key.");
  return {
    ...openai,
    id: OPENAI_DECISIONS,
    name: "OpenAI decisions",
    auth: { apiKey },
    getModels: () => [],
    getAllModels: () =>
      (openai.getAllModels?.() ?? [])
        .filter((model) => isModelType(model, "classifier"))
        .map((model) => ({ ...model, provider: OPENAI_DECISIONS })),
  };
}
