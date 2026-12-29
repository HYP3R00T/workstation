// A model provider for tests and browser checks, so sign-ins can be tried without a real provider.
import { unwrap } from "../base/provenance/envelope.ts";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
  type Provider,
} from "../models/engine/ai.ts";

/**
 * A provider for tests that signs in like a real one, all inside the process: OAuth shows a sign-in page and asks
 * for the code from it, an API key is asked for as a secret. Its one model answers "Fake answer to: <prompt>".
 */
export function createFakeProvider(): Provider {
  const faux = fauxProvider({
    provider: FAKE_PROVIDER,
    models: [
      { id: FAKE_MODEL, name: "Fake model" },
      { id: FAKE_THINKER, name: "Fake thinker", reasoning: true },
    ],
  });
  const step: FauxResponseFactory = (context) => {
    faux.appendResponses([step]);
    const last = context.messages.findLast(
      (message) => message.role === "user",
    );
    const text =
      typeof last?.content === "string"
        ? last.content
        : (last?.content ?? [])
            .map((part) => (part.type === "text" ? part.text : ""))
            .join("");
    return fauxAssistantMessage(`Fake answer to: ${unwrap(text)}`);
  };
  faux.setResponses([step]);
  return {
    ...faux.provider,
    name: "Fake",
    auth: {
      oauth: {
        name: "Fake (subscription)",
        loginLabel: "Sign in with Fake",
        isSubscription: true,
        login: async (interaction) => {
          interaction.notify({
            type: "auth_url",
            url: "https://fake.invalid/authorize",
            instructions: "Sign in, then paste the code.",
          });
          const code = await interaction.prompt({
            type: "manual_code",
            message: "Paste the code from the page",
          });
          return {
            type: "oauth",
            access: `access-${code}`,
            refresh: `refresh-${code}`,
            expires: Date.now() + 3_600_000,
          };
        },
        refresh: async (credential) => credential,
        toAuth: async (credential) => ({ apiKey: credential.access }),
      },
      apiKey: {
        name: "Fake API key",
        login: async (interaction) => ({
          type: "api_key",
          key: await interaction.prompt({
            type: "secret",
            message: "Fake API key",
          }),
        }),
        resolve: async ({ credential }) =>
          credential?.key === undefined
            ? undefined
            : { auth: { apiKey: credential.key }, source: "stored" },
      },
    },
  };
}

export const FAKE_PROVIDER = "fake";
export const FAKE_MODEL = "fake-1";
/** A fake model that thinks, for thinking levels. */
export const FAKE_THINKER = "fake-thinker";
