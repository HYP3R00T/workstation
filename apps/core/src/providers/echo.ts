// The model Core starts with, before any real provider is connected: it answers with exactly what was typed.
// It needs no sign-in, and the web app hides it once a real provider is connected (see ProviderHost.state).
import type { Message } from "../engine/ai.ts";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
} from "../engine/ai-faux.ts";
import { unwrap } from "../provenance/envelope.ts";

export const ECHO_PROVIDER = "echo";
export const ECHO_MODEL = "echo-1";

function lastUserText(messages: readonly Message[]): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role !== "user") continue;
    const { content } = message;
    // The echo repeats what was written, not the envelope Core put it in.
    if (typeof content === "string") return unwrap(content);
    return unwrap(
      content.map((part) => (part.type === "text" ? part.text : "")).join(""),
    );
  }
  return "";
}

export const echoAnswer: FauxResponseFactory = (context) =>
  fauxAssistantMessage(lastUserText(context.messages));

export function createEchoProvider() {
  const faux = fauxProvider({
    provider: ECHO_PROVIDER,
    models: [{ id: ECHO_MODEL, name: "Echo" }],
  });
  // The faux provider answers from a queue: keep one step in it, always.
  const step: FauxResponseFactory = (...args) => {
    faux.appendResponses([step]);
    return echoAnswer(...args);
  };
  faux.setResponses([step]);
  return { ...faux.provider, name: "Echo" };
}
