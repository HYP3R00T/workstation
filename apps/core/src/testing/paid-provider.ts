// A provider for tests that is signed in with an API key and charges the same for every answer.
import { unwrap } from "../base/provenance/envelope.ts";
import {
  createAssistantMessageEventStream,
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
  type Provider,
} from "../models/engine/ai.ts";

export type PaidProvider = Provider & {
  /** What each request asked, by its newest user message. */
  asked: string[];
  /** What it answers; "Paid answer" unless set. */
  next: FauxResponseFactory;
};

export function paidProvider(id: string, dollars: number): PaidProvider {
  const faux = fauxProvider({
    provider: id,
    models: [
      {
        id: `${id}-1`,
        cost: { input: 1, output: 5, cacheRead: 0, cacheWrite: 0 },
      },
    ],
  });
  const send = faux.provider.streamSimple.bind(faux.provider);
  const provider: PaidProvider = {
    ...faux.provider,
    name: id,
    asked: [],
    next: () => fauxAssistantMessage("Paid answer"),
    auth: {
      apiKey: {
        name: `${id} key`,
        login: async () => ({ type: "api_key", key: "k" }),
        resolve: async ({ credential }) =>
          credential?.key === undefined
            ? undefined
            : { auth: { apiKey: credential.key }, source: "stored" },
      },
    },
    streamSimple: (...args) => {
      const charged = createAssistantMessageEventStream();
      void (async () => {
        for await (const event of send(...args)) {
          if (event.type === "done") event.message.usage.cost.total = dollars;
          charged.push(event);
        }
      })();
      return charged;
    },
  };
  const step: FauxResponseFactory = (...args) => {
    faux.appendResponses([step]);
    const last = args[0].messages.findLast((item) => item.role === "user");
    const content = last?.content ?? "";
    provider.asked.push(
      unwrap(
        typeof content === "string"
          ? content
          : content
              .map((part) => (part.type === "text" ? part.text : ""))
              .join(""),
      ),
    );
    return provider.next(...args);
  };
  faux.setResponses([step]);
  return provider;
}

/** The credentials file of a Core that is signed in to these with a key. */
export const keysFor = (...providers: readonly Provider[]): string =>
  JSON.stringify({
    version: 1,
    credentials: Object.fromEntries(
      providers.map(({ id }) => [id, { type: "api_key", key: "k" }]),
    ),
  });
