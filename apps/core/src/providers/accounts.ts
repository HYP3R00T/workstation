// A second account at a provider that is signed in to already, such as one for work beside one's own. It is the same
// provider under an id of its own ("openai-codex~2"), so it has its own sign-in, its own models in the picker and its
// own usage. Pi reads some of a provider's rules from its id, so a request goes out under the provider's own id and
// its answer comes back under the account's.
import { baseProvider } from "@workstation/protocol";
import {
  type AnyModel,
  type AssistantMessage,
  type AssistantMessageEvent,
  createAssistantMessageEventStream,
  type Provider,
} from "../engine/ai.ts";

type Stream = ReturnType<Provider["streamSimple"]>;
type Transcript = Parameters<Provider["streamSimple"]>[1];

export function accountOf(base: Provider, id: string, name: string): Provider {
  const own = base.id;
  const ours = <T extends { provider: string }>(item: T): T => ({
    ...item,
    provider: id,
  });
  const theirs = <T extends { provider: string }>(item: T): T => ({
    ...item,
    provider: own,
  });
  // Asked for on every request, and compared by identity, so each list is made once.
  const made = new WeakMap<object, readonly AnyModel[]>();
  const listed = <T extends AnyModel>(models: readonly T[]): readonly T[] => {
    let found = made.get(models);
    if (found === undefined) {
      found = models.map(ours);
      made.set(models, found);
    }
    return found as readonly T[];
  };
  const sent = (context: Transcript): Transcript => ({
    ...context,
    messages: context.messages.map((message) =>
      message.role === "assistant" && message.provider === id
        ? theirs(message)
        : message,
    ),
  });
  const { generateImages, classify } = base;
  return {
    id,
    name,
    auth: base.auth,
    ...(base.baseUrl === undefined ? {} : { baseUrl: base.baseUrl }),
    ...(base.headers === undefined ? {} : { headers: base.headers }),
    ...(base.chatApis === undefined ? {} : { chatApis: base.chatApis }),
    ...(base.imageApis === undefined ? {} : { imageApis: base.imageApis }),
    ...(base.classifierApis === undefined
      ? {}
      : { classifierApis: base.classifierApis }),
    ...(base.filterModels === undefined
      ? {}
      : { filterModels: base.filterModels }),
    ...(base.filterAllModels === undefined
      ? {}
      : { filterAllModels: base.filterAllModels }),
    getModels: () => listed(base.getModels()),
    getAllModels: () => listed(base.getAllModels?.() ?? base.getModels()),
    stream: (model, context, options) =>
      renamed(base.stream(theirs(model), sent(context), options), ours),
    streamSimple: (model, context, options) =>
      renamed(base.streamSimple(theirs(model), sent(context), options), ours),
    ...(generateImages === undefined
      ? {}
      : {
          generateImages: async (model, context, options) =>
            ours(await generateImages(theirs(model), context, options)),
        }),
    ...(classify === undefined
      ? {}
      : {
          classify: async (model, context, options) =>
            ours(await classify(theirs(model), context, options)),
        }),
  };
}

function renamed(
  from: Stream,
  name: (message: AssistantMessage) => AssistantMessage,
): Stream {
  const stream = createAssistantMessageEventStream();
  const event = (item: AssistantMessageEvent): AssistantMessageEvent => {
    if (item.type === "done") return { ...item, message: name(item.message) };
    if (item.type === "error") return { ...item, error: name(item.error) };
    return { ...item, partial: name(item.partial) };
  };
  void (async () => {
    for await (const item of from) stream.push(event(item));
  })();
  return stream;
}

/** An id for one more account at a provider, given the ids there are. */
export function nextAccountId(
  provider: string,
  taken: (id: string) => boolean,
): string {
  for (let number = 2; ; number++) {
    const id = `${baseProvider(provider)}~${number}`;
    if (!taken(id)) return id;
  }
}
