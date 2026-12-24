// What the owner added to Pi's providers: models at an address of their own (a local server, or any service that speaks
// OpenAI's chat API), more accounts at a provider, and models a provider listed that Pi's catalog does not have yet.
// Kept in `core/providers.json` on this computer; keys and sign-ins stay in the credential store, one per id.
import { readFile } from "node:fs/promises";
import type {
  AddProvider,
  ModelAbilities,
  OwnModel,
} from "@workstation/protocol";
import { baseProvider } from "@workstation/protocol";
import {
  createProvider,
  envApiKeyAuth,
  type Model,
  type MutableModels,
  type Provider,
} from "../engine/ai.ts";
import { openAICompletionsApi } from "../engine/ai-completions.ts";
import { messageOf } from "../shared/errors.ts";
import { writePrivateFile } from "../storage/home.ts";
import { accountOf, nextAccountId } from "./accounts.ts";
import type { FileCredentialStore } from "./credentials.ts";
import {
  type Listed,
  listRequest,
  newModels,
  readList,
} from "./listed-models.ts";
import { ProviderError } from "./logins.ts";

type Custom = {
  id: string;
  name: string;
  address: string;
  models: OwnModel[];
  /** The name of the studio that brought it: it goes with the studio. */
  studio?: string;
};

/** Models at an address, as a studio brings them. */
export type StudioModels = Required<Custom> & {
  /** The server asks for a key. */
  key: boolean;
};

type FileShape = {
  version: 1;
  custom: Custom[];
  accounts: { id: string; name: string }[];
  /** Listed models Pi's catalog lacked, by provider. */
  listed: Record<string, Listed[]>;
};

/** A key for a server that asks for none: the store holds one credential per connected provider. */
const NO_KEY = "none";
const LIST_TIMEOUT = 10_000;
/** What a model is taken to hold when its server does not say. */
const CONTEXT = 32_768;

export class OwnProviders {
  readonly #path: string;
  readonly #models: MutableModels;
  readonly #credentials: FileCredentialStore;
  readonly #file: FileShape;
  /** Pi's own providers whose listed models were added, as Pi has them. */
  readonly #catalog = new Map<string, Provider>();

  private constructor(
    path: string,
    models: MutableModels,
    credentials: FileCredentialStore,
    file: FileShape,
  ) {
    this.#path = path;
    this.#models = models;
    this.#credentials = credentials;
    this.#file = file;
    for (const custom of file.custom)
      models.setProvider(customProvider(custom));
    for (const id of Object.keys(file.listed)) this.#applyListed(id);
    for (const { id, name } of file.accounts) this.#applyAccount(id, name);
  }

  static async open(
    path: string,
    models: MutableModels,
    credentials: FileCredentialStore,
  ): Promise<OwnProviders> {
    const file = await readFile(path, "utf8")
      .then((text) => JSON.parse(text) as Partial<FileShape>)
      .catch((error: unknown): Partial<FileShape> => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
        throw error;
      });
    return new OwnProviders(path, models, credentials, {
      version: 1,
      custom: file.custom ?? [],
      accounts: file.accounts ?? [],
      listed: file.listed ?? {},
    });
  }

  /** The address of a provider the owner added; undefined for any other. */
  address(id: string): string | undefined {
    return this.#custom(id)?.address;
  }

  /** Adds the models at an address, and returns the new provider's id. It must answer. */
  async add({ name, address, key }: AddProvider): Promise<string> {
    const url = new URL(address);
    if (url.pathname === "/") url.pathname = "/v1";
    const base = url.href.replace(/\/+$/, "");
    const slug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "own";
    let id = slug;
    for (let n = 2; this.#models.getProvider(id) !== undefined; n++)
      id = `${slug}-${n}`;
    const listed = await fetchList("openai-completions", base, key);
    const custom: Custom = {
      id,
      name,
      address: base,
      models: (listed ?? []).map(asOwn),
    };
    this.#file.custom.push(custom);
    this.#models.setProvider(customProvider(custom));
    await this.#credentials.modify(id, async () => ({
      type: "api_key",
      key: key ?? NO_KEY,
    }));
    await this.#save();
    return id;
  }

  /** Adds one more account at a provider, not signed in yet, and returns its id. */
  async addAccount(provider: string, name: string): Promise<string> {
    const base = this.#models.getProvider(baseProvider(provider));
    if (base === undefined || this.#custom(base.id) !== undefined)
      throw new ProviderError(400, "That provider takes one connection.");
    const id = nextAccountId(
      base.id,
      (taken) => this.#models.getProvider(taken) !== undefined,
    );
    const account = { id, name };
    this.#file.accounts.push(account);
    this.#applyAccount(id, name);
    await this.#save();
    return id;
  }

  /** The studio that brought a provider. */
  studioOf(id: string): string | undefined {
    return this.#custom(id)?.studio;
  }

  /** The providers studios brought. */
  fromStudios(): string[] {
    return this.#file.custom.flatMap((item) =>
      item.studio === undefined ? [] : [item.id],
    );
  }

  /** Adds or changes one a studio brings. What the owner said of its models stays. */
  async setFromStudio({ key, ...given }: StudioModels): Promise<void> {
    const old = this.#custom(given.id);
    if (old === undefined && this.#models.getProvider(given.id) !== undefined)
      throw new ProviderError(409, `There is already a provider ${given.id}.`);
    const next: Custom = {
      ...given,
      models: [
        ...given.models.map(
          (model) =>
            old?.models.find((item) => item.id === model.id && item.set) ??
            model,
        ),
        ...(old?.models.filter(
          (item) =>
            item.byHand === true && !given.models.some((m) => m.id === item.id),
        ) ?? []),
      ],
    };
    if (JSON.stringify(old) === JSON.stringify(next)) return;
    this.#file.custom = [
      ...this.#file.custom.filter((item) => item !== old),
      next,
    ];
    this.#models.setProvider(customProvider(next));
    if (!key)
      await this.#credentials.modify(next.id, async () => ({
        type: "api_key",
        key: NO_KEY,
      }));
    await this.#save();
  }

  /** Whether the owner added it, so that it can be removed. */
  has(id: string): boolean {
    return (
      (this.#custom(id)?.studio === undefined &&
        this.#custom(id) !== undefined) ||
      this.#file.accounts.some((account) => account.id === id)
    );
  }

  /** Forgets an added provider or account. Its credential is gone before: see `ProviderHost.remove`. */
  async remove(id: string): Promise<void> {
    this.#file.custom = this.#file.custom.filter((item) => item.id !== id);
    this.#file.accounts = this.#file.accounts.filter((item) => item.id !== id);
    this.#models.deleteProvider(id);
    await this.#save();
  }

  /** Sets what a model at an own address can do, adding it when the server did not list it. */
  async setModel(
    id: string,
    model: string,
    { removed, ...abilities }: ModelAbilities,
  ): Promise<void> {
    const custom = this.#custom(id);
    if (custom === undefined)
      throw new ProviderError(400, "Only models at your own address.");
    const at = custom.models.findIndex((item) => item.id === model);
    if (removed === true) {
      if (at >= 0) custom.models.splice(at, 1);
    } else {
      const next: OwnModel = {
        ...(custom.models[at] ?? { id: model, byHand: true }),
        ...abilities,
        // The server's list no longer changes what the owner said.
        set: true,
      };
      if (at >= 0) custom.models[at] = next;
      else custom.models.push(next);
    }
    this.#models.setProvider(customProvider(custom));
    await this.#save();
  }

  /** Asks a provider for its list again, and returns how many models are new. */
  async refresh(id: string): Promise<number> {
    const custom = this.#custom(id);
    const key = await this.#key(id);
    if (custom !== undefined) {
      const listed = await fetchList("openai-completions", custom.address, key);
      if (listed === undefined)
        throw new ProviderError(502, `${custom.name} has no list of models.`);
      const before = new Map(custom.models.map((item) => [item.id, item]));
      custom.models = [
        ...listed.map((item) => {
          const old = before.get(item.id);
          return old?.set === true ? old : asOwn(item);
        }),
        ...custom.models.filter(
          (item) =>
            item.byHand === true && !listed.some((one) => one.id === item.id),
        ),
      ];
      this.#models.setProvider(customProvider(custom));
      await this.#save();
      return custom.models.filter((item) => !before.has(item.id)).length;
    }
    const pi = baseProvider(id);
    const provider = this.#catalog.get(pi) ?? this.#models.getProvider(pi);
    const like = provider
      ?.getModels()
      .find((model) => /^https?:\/\/[^{]+$/.test(model.baseUrl));
    if (provider === undefined || like === undefined || key === undefined)
      throw new ProviderError(
        409,
        "Its models are read from its list only with an API key.",
      );
    const listed = await fetchList(like.api, like.baseUrl, key);
    if (listed === undefined)
      throw new ProviderError(502, `${provider.name} gave no list of models.`);
    const before = new Set(
      (this.#file.listed[pi] ?? []).map((item) => item.id),
    );
    const fresh = new Set(
      newModels(provider.getModels(), listed).map((model) => model.id),
    );
    this.#file.listed[pi] = listed.filter((item) => fresh.has(item.id));
    this.#applyListed(pi);
    await this.#save();
    return [...fresh].filter((model) => !before.has(model)).length;
  }

  async #key(id: string): Promise<string | undefined> {
    const credential = await this.#credentials.read(id);
    return credential?.type === "api_key" && credential.key !== NO_KEY
      ? credential.key
      : undefined;
  }

  #custom(id: string): Custom | undefined {
    return this.#file.custom.find((item) => item.id === id);
  }

  #applyAccount(id: string, name: string): void {
    const base = this.#models.getProvider(baseProvider(id));
    // Pi may drop a provider; its accounts then wait in the file.
    if (base !== undefined) this.#models.setProvider(accountOf(base, id, name));
  }

  /** Puts a provider's listed models behind Pi's own. Pi's catalog wins once it has them too. */
  #applyListed(id: string): void {
    const provider = this.#catalog.get(id) ?? this.#models.getProvider(id);
    if (provider === undefined) return;
    this.#catalog.set(id, provider);
    const all = provider.getAllModels?.() ?? provider.getModels();
    const added = newModels(all, this.#file.listed[id] ?? []);
    const models = [...provider.getModels(), ...added];
    const every = [...all, ...added];
    this.#models.setProvider({
      ...provider,
      getModels: () => models,
      getAllModels: () => every,
    });
    for (const account of this.#file.accounts)
      if (baseProvider(account.id) === id)
        this.#applyAccount(account.id, account.name);
  }

  async #save(): Promise<void> {
    await writePrivateFile(
      this.#path,
      `${JSON.stringify(this.#file, null, 2)}\n`,
    );
  }
}

function asOwn(item: Listed): OwnModel {
  const { id, name, contextWindow, images, reasoning } = item;
  return {
    id,
    ...(name === undefined ? {} : { name }),
    ...(contextWindow === undefined ? {} : { contextWindow }),
    ...(images === undefined ? {} : { images }),
    ...(reasoning === undefined ? {} : { reasoning }),
  };
}

function customProvider({ id, name, address, models }: Custom): Provider {
  return createProvider({
    id,
    name,
    baseUrl: address,
    auth: { apiKey: envApiKeyAuth("API key", []) },
    api: { "openai-completions": openAICompletionsApi() },
    models: models.map((model): Model<"openai-completions"> => {
      const contextWindow = model.contextWindow ?? CONTEXT;
      return {
        id: model.id,
        name: model.name ?? model.id,
        api: "openai-completions",
        provider: id,
        baseUrl: address,
        reasoning: model.reasoning === true,
        input: model.images === true ? ["text", "image"] : ["text"],
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow,
        maxTokens: Math.min(16_384, Math.floor(contextWindow / 2)),
      };
    }),
  });
}

/** The models at an address; undefined when it answers but keeps no list. */
async function fetchList(
  api: string,
  baseUrl: string,
  key: string | undefined,
): Promise<Listed[] | undefined> {
  const { url, headers } = listRequest(api, baseUrl, key);
  const { host } = new URL(url);
  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      // A redirect could carry the key to another place.
      redirect: "error",
      signal: AbortSignal.timeout(LIST_TIMEOUT),
    });
  } catch (error) {
    // Two addresses refused at once come without a message of their own, only a code.
    const { cause } = error as { cause?: { code?: string } };
    throw new ProviderError(
      502,
      `Nothing answered at ${host} (${cause?.code ?? messageOf(error)}).`,
    );
  }
  if (response.status === 401 || response.status === 403)
    throw new ProviderError(502, `${host} refused the key.`);
  if (!response.ok) return undefined;
  const body = await response.json().catch(() => undefined);
  return body === undefined ? undefined : readList(body);
}
