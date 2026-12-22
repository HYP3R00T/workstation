// The scripted model as a provider: a stand-in for a real one, so Core can be run and tested with no login anywhere.
import { type FauxResponseFactory, fauxProvider } from "../engine/ai-faux.ts";
import { answer } from "./answers.ts";

export const STUB_PROVIDER = "stub";

export const STUB_MODEL = "stub-1";

export function createStubProvider(options: { tokensPerSecond: number }) {
  const faux = fauxProvider({
    provider: STUB_PROVIDER,
    models: [{ id: STUB_MODEL, name: "Stub model" }],
    ...(options.tokensPerSecond > 0
      ? { tokensPerSecond: options.tokensPerSecond }
      : {}),
  });
  // The faux provider answers from a queue. Keep one step in it, always: each step queues the next before it answers.
  const step: FauxResponseFactory = (...args) => {
    faux.appendResponses([step]);
    return answer(...args);
  };
  faux.setResponses([step]);
  return { ...faux.provider, name: "Stub model" };
}
