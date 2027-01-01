// Model providers: every provider Pi's provider layer ships, connected and chosen from the web app.
//
// Core builds on Pi's own registry (`builtinModels`), so a provider Pi adds shows up here with its own sign-in methods
// (OAuth, device code, API key) and model list, with no code of ours per provider. Core owns three things around it:
// - Credentials. Core stores them itself (see credentials.ts) and resolves auth only from them: the auth context
//   below sees no environment variables and no files, so Core never picks up a key from the shell or reads another
//   tool's login files. Providers whose auth only works from such files (AWS profiles, gcloud) are left out.
// - Sign-ins. A sign-in runs inside Core. Its questions and links go to the web app as `LoginState`; the answers
//   come back over HTTP. A secret answer is passed to Pi and never stored in the state, shown back or logged.
// - The model choice, which is the conversation's own setting in Durable, so it survives restarts.

import type {
  AddProvider,
  AnswerLength,
  LoginState,
  ModelInfo,
  ModelOptions,
  ModelRef,
  OwnModelChange,
  ProviderInfo,
  ProviderState,
} from "@workstation/protocol";
import { baseProvider } from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { given } from "../../base/shared/given.ts";
import { CLAUDE_CODE } from "../claude-code/models.ts";
import {
  CLAUDE_MODELS,
  onClaude,
  whereInstalled,
} from "../claude-code/runs-on.ts";
import {
  type AnyModel,
  type AuthContext,
  type AuthType,
  clampThinkingLevel,
  getSupportedThinkingLevels,
  isModelType,
  type ModelThinkingLevel,
  type MutableModels,
  type Provider,
} from "../engine/ai.ts";
import { builtinModels } from "../engine/ai-providers.ts";
import { isFreeModel } from "../engine/free-models.ts";
import { programOf, programOfProvider } from "../programs/programs.ts";
import { withChatgptImages } from "./chatgpt-images.ts";
import { FileCredentialStore } from "./credentials.ts";
import { keyPageOf } from "./key-links.ts";
import { Logins, ProviderError } from "./logins.ts";
import { OPENAI_DECISIONS, openaiDecisions } from "./openai-decisions.ts";
import { OwnProviders, type StudioModels } from "./own-providers.ts";
import { controlsFor } from "./provider-options.ts";

/** Providers whose auth comes only from other tools' files (AWS profiles, gcloud application default credentials). */
const LEFT_OUT = new Set(["amazon-bedrock", "google-vertex"]);

/** Resolve auth only from Core's own credentials: no environment variables, no files. */
const SEALED_AUTH_CONTEXT: AuthContext = {
  env: async () => undefined,
  fileExists: async () => false,
};

/** The model and thinking level new conversations start with, which the conversations keep. */

type ModelSetting = {
  get(): Promise<ModelRef | undefined>;
  set(model: ModelRef): Promise<void>;
  thinking(): Promise<string>;
  setThinking(level: ModelThinkingLevel): Promise<void>;
  /** The model picker's Fast switch and answer length for new conversations. */
  options?(): { fast?: boolean; answerLength?: AnswerLength };
  setOptions?(change: ModelOptions): Promise<void>;
  /** A provider was disconnected: conversations using it must stop. */
  forget(providerId: string): Promise<void>;
};

type ProviderHostOptions = {
  credentialsPath: string;
  deviceIdPath: string;
  /** What the owner added: own addresses, accounts and newly listed models. */
  ownPath: string;
  /** Providers that need no sign-in and are always there, such as the stub. The first one's first model is the default. */
  builtin: readonly Provider[];
  /** The Claude Code installed here. */
  claude?: {
    provider: Provider;
    installed: () => Promise<boolean>;
    /** Whether its sign-in is a plan, not a key paid by use. */
    onPlan: () => Promise<boolean>;
  };
  /** More providers, for tests. */
  extra?: readonly Provider[];
  log: Logger;
};

export class ProviderHost {
  readonly models: MutableModels;
  readonly #credentials: FileCredentialStore;
  readonly #builtin: ReadonlySet<string>;
  readonly #default: ModelRef;
  readonly #claude: ProviderHostOptions["claude"];
  readonly #log: Logger;
  /** The sign-in running now. */
  readonly logins: Logins;
  readonly #own: OwnProviders;
  readonly #clients = new Set<(state: ProviderState) => void>();
  /** Told when a provider is signed in to or disconnected. */
  onCredential: (providerId: string) => void = () => {};
  #setting: ModelSetting | undefined;

  private constructor(
    models: MutableModels,
    credentials: FileCredentialStore,
    own: OwnProviders,
    options: ProviderHostOptions,
  ) {
    this.#own = own;
    this.models = models;
    this.#credentials = credentials;
    this.#builtin = new Set(options.builtin.map((provider) => provider.id));
    const first = options.builtin[0];
    const firstModel = first?.getModels()[0];
    if (first === undefined || firstModel === undefined) {
      throw new Error("ProviderHost needs a built-in provider with a model.");
    }
    this.#default = { provider: first.id, modelId: firstModel.id };
    this.#claude = options.claude;
    this.#log = options.log;
    this.logins = new Logins({
      models,
      deviceIdPath: options.deviceIdPath,
      log: options.log,
      changed: () => this.#changed(),
      connected: (providerId) => this.onCredential(providerId),
    });
  }

  static async open(options: ProviderHostOptions): Promise<ProviderHost> {
    const credentials = await FileCredentialStore.open(options.credentialsPath);
    const models = builtinModels({
      credentials,
      authContext: SEALED_AUTH_CONTEXT,
    });
    for (const id of LEFT_OUT) models.deleteProvider(id);
    const anthropic = models.getProvider("anthropic");
    if (anthropic !== undefined) models.setProvider(withKeyOnly(anthropic));
    const openai = models.getProvider("openai");
    const codex = models.getProvider("openai-codex");
    for (const provider of [
      ...options.builtin,
      ...(options.claude === undefined ? [] : [options.claude.provider]),
      ...(openai === undefined ? [] : [openaiDecisions(openai)]),
      ...(codex === undefined ? [] : [withChatgptImages(codex)]),
      ...(options.extra ?? []),
    ]) {
      models.setProvider(provider);
    }
    if (options.claude !== undefined)
      whereInstalled(models, options.claude.installed);
    const own = await OwnProviders.open(
      options.ownPath,
      models,
      credentials,
      options.log,
    );
    return new ProviderHost(models, credentials, own, options);
  }

  get defaultModel(): ModelRef {
    return this.#default;
  }

  /** Whether the provider is signed in with a subscription, not an API key. */
  async isSubscription(providerId: string): Promise<boolean> {
    if (providerId === this.#claude?.provider.id) return this.#claude.onPlan();
    return (
      this.models.getProvider(providerId)?.auth.oauth?.isSubscription ===
        true && (await this.#credentials.read(providerId))?.type === "oauth"
    );
  }

  /** Connect the conversation's model setting; done once the conversation is open. */
  attach(setting: ModelSetting): void {
    this.#setting = setting;
  }

  /** The default model, or how Claude Code is signed in, changed: everyone who shows models is told. */
  changed(): Promise<void> {
    return this.#changed();
  }

  async state(): Promise<ProviderState> {
    const stored = new Map(
      (await this.#credentials.list()).map((info) => [
        info.providerId,
        info.type,
      ]),
    );
    const model = await this.currentModel();
    const installed = (await this.#claude?.installed()) === true;
    const realConnected = [...stored.keys()].some(
      (id) => !this.#builtin.has(id),
    );
    const providers: ProviderInfo[] = this.models
      .getProviders()
      .filter(({ id }) => id !== CLAUDE_CODE || installed)
      .map((provider) => {
        const builtin = this.#needsNoSignIn(provider.id);
        const methods: ProviderInfo["methods"] = [];
        const { oauth, apiKey } = provider.auth;
        if (!builtin && oauth !== undefined) {
          methods.push({
            type: "oauth",
            label: oauth.loginLabel ?? `Sign in with ${oauth.name}`,
            subscription: oauth.isSubscription === true,
          });
        }
        if (!builtin && apiKey?.login !== undefined) {
          methods.push({
            type: "api_key",
            label: apiKey.name,
            subscription: false,
          });
        }
        const kept = stored.get(provider.id);
        // Signed in where that was offered: here it does nothing.
        const connected =
          kept === "oauth" && !builtin && oauth === undefined
            ? undefined
            : kept;
        const address = this.#own.address(provider.id);
        const models = this.models.getAllModels(provider.id);
        const count = (test: (model: AnyModel) => boolean) =>
          models.filter(test).length;
        return {
          id: provider.id,
          name: provider.name,
          methods,
          ...(connected === undefined ? {} : { connected }),
          models: models.length,
          imageModels: count((model) => isModelType(model, "image")),
          decisionModels: count((model) => isModelType(model, "classifier")),
          freeModels: count((model) => isFreeModel(provider.id, model)),
          builtin,
          ...given({ program: programOfProvider(provider.id)?.shown }),
          ...(address === undefined ? {} : { address }),
          ...(this.#own.has(provider.id) ? { own: true } : {}),
          ...(connected === "api_key" ||
          (connected !== undefined && provider.refreshModels !== undefined)
            ? { rereads: true }
            : {}),
          ...given({ studio: this.#own.studioOf(provider.id) }),
          ...(keyPageOf(baseProvider(provider.id)) === undefined ||
          !methods.some((m) => m.type === "api_key")
            ? {}
            : { keyUrl: keyPageOf(baseProvider(provider.id)) }),
        };
      })
      // The built-in model is for before anything real answers; then it leaves the lists.
      .filter((info) =>
        info.program
          ? true
          : info.builtin
            ? !realConnected && programOf(model).provider === undefined
            : info.methods.length > 0,
      )
      .sort(
        (a, b) =>
          Number(b.builtin) - Number(a.builtin) ||
          Number(b.connected !== undefined) -
            Number(a.connected !== undefined) ||
          a.name.localeCompare(b.name),
      );
    const login = this.logins.state;
    const thinking = await this.#thinking(model);
    return {
      providers,
      model,
      defaultModel: this.#default,
      thinkingLevel: thinking.level,
      thinkingLevels: thinking.levels,
      ...this.#setting?.options?.(),
      controls: controlsFor(
        this.models.getModel(model.provider, model.modelId),
      ),
      ...(login === undefined ? {} : { login: structuredClone(login) }),
      ...(installed ? { ofPrograms: [...CLAUDE_MODELS] } : {}),
    };
  }

  /** Sets the Fast switch and the answer length new conversations start with. */
  async chooseOptions(change: ModelOptions): Promise<void> {
    await this.#requireSetting().setOptions?.(change);
    await this.#changed();
  }

  async currentModel(): Promise<ModelRef> {
    const stored = await this.#setting?.get();
    // A model that is no longer there (the old stub, say) is replaced by the default.
    return stored !== undefined &&
      this.models.getModel(stored.provider, stored.modelId) !== undefined
      ? stored
      : this.#default;
  }

  /** The model's supported thinking levels, and the conversation's level clamped to them. */
  async #thinking(
    ref: ModelRef,
  ): Promise<{ level: ModelThinkingLevel; levels: ModelThinkingLevel[] }> {
    const model = this.models.getModel(ref.provider, ref.modelId);
    const stored = ((await this.#setting?.thinking()) ??
      "off") as ModelThinkingLevel;
    if (model === undefined) return { level: "off", levels: ["off"] };
    return {
      level: clampThinkingLevel(model, stored),
      levels: getSupportedThinkingLevels(model),
    };
  }

  /** Set the conversation's thinking level, one the model in use supports. */
  async chooseThinking(level: string): Promise<void> {
    const { levels } = await this.#thinking(await this.currentModel());
    const choice = levels.find((item) => item === level);
    if (choice === undefined) {
      throw new ProviderError(
        400,
        `This model's thinking levels are ${levels.join(", ")}.`,
      );
    }
    await this.#requireSetting().setThinking(choice);
    this.#log.info(`thinking level set to ${choice}`);
    await this.#changed();
  }

  /** Get the state now, then every change, until the returned function is called. */
  async subscribe(send: (state: ProviderState) => void): Promise<() => void> {
    this.#clients.add(send);
    send(await this.state());
    return () => this.#clients.delete(send);
  }

  /** A provider's chat models. */
  modelsOf(providerId: string): ModelInfo[] {
    return this.models
      .getModels(this.#provider(providerId).id)
      .map((model) => infoOf(model));
  }

  /**
   * Every model of a provider. A picture or decision model the sign-in in use does not reach is
   * left out, or says where to connect it.
   */
  async catalogOf(providerId: string): Promise<ModelInfo[]> {
    const { id } = this.#provider(providerId);
    const all = this.models.getAllModels(id);
    const connected = (await this.#credentials.read(id)) !== undefined;
    const reached = new Set(
      connected ? await this.models.getAllAvailable(id) : all,
    );
    return all.flatMap((model) => {
      const info = infoOf(model);
      if (info.kind === "chat" || reached.has(model)) return [info];
      return id === "openai" && info.kind === "decision"
        ? [{ ...info, connectAt: OPENAI_DECISIONS }]
        : [];
    });
  }

  /** Adds the models at an address of the owner's, which is connected at once. */
  async addOwn(request: AddProvider): Promise<string> {
    const id = await this.#own.add(request);
    this.#log.info(`added provider ${id}`);
    this.onCredential(id);
    await this.#changed();
    return id;
  }

  /** Adds one more account at a provider, to be signed in to. */
  async addAccount(providerId: string, name: string): Promise<string> {
    const id = await this.#own.addAccount(this.#provider(providerId).id, name);
    this.#log.info(`added account ${id}`);
    await this.#changed();
    return id;
  }

  /** Disconnects and forgets a provider or an account the owner added. */
  async removeOwn(providerId: string): Promise<void> {
    if (!this.#own.has(providerId))
      throw new ProviderError(404, "Only what you added can be removed.");
    if (this.logins.state?.provider === providerId) this.logins.cancelActive();
    await this.disconnect(providerId);
    await this.#own.remove(providerId);
    await this.#changed();
  }

  /** Makes the providers studios bring match `wishes`: one no studio brings now is disconnected and gone. */
  async followStudios(
    wishes: readonly StudioModels[],
    problem: (wish: StudioModels, error: unknown) => void,
  ): Promise<void> {
    const before = JSON.stringify(this.#own.fromStudios());
    for (const id of this.#own.fromStudios())
      if (!wishes.some((wish) => wish.id === id)) {
        await this.disconnect(id);
        await this.#own.remove(id);
      }
    for (const wish of wishes)
      await this.#own
        .setFromStudio(wish)
        .catch((error: unknown) => problem(wish, error));
    if (wishes.length > 0 || before !== "[]") await this.#changed();
  }

  /** Reads a provider's list of models again, and says how many are new. */
  async refreshModels(providerId: string): Promise<number> {
    const provider = this.#provider(providerId);
    const added =
      provider.refreshModels === undefined
        ? await this.#own.refresh(provider.id)
        : await this.#reread(provider);
    await this.#changed();
    return added;
  }

  /** The provider's own way to its list, which works with a sign-in too (Radius). */
  async #reread(provider: Provider): Promise<number> {
    const { id, name } = provider;
    const ids = () => this.models.getAllModels(id).map((model) => model.id);
    const before = new Set(ids());
    const { errors } = await this.models.refresh({
      providers: [id],
      force: true,
    });
    const error = errors.get(id);
    if (error !== undefined) {
      this.#log.warn(`could not read the model list of provider ${id}`, {
        error,
      });
      throw new ProviderError(502, `${name} gave no list of models.`);
    }
    return ids().filter((model) => !before.has(model)).length;
  }

  /** Changes, adds or removes a model at an own address. */
  async setOwnModel({ id, ...abilities }: OwnModelChange, providerId: string) {
    await this.#own.setModel(this.#provider(providerId).id, id, abilities);
    await this.#changed();
  }

  /** Reads the model lists that come from the provider itself (Radius): when Core starts and after a sign-in. */
  async refreshCatalogs(): Promise<void> {
    const { errors } = await this.models.refresh();
    for (const [id, error] of errors)
      this.#log.warn(`could not read the model list of provider ${id}`, {
        error,
      });
    await this.#changed();
  }

  /** Refuses a model that does not exist, or whose provider is not connected. */
  async checkModel(model: ModelRef): Promise<void> {
    const provider = this.#provider(model.provider);
    if (this.models.getModel(model.provider, model.modelId) === undefined) {
      throw new ProviderError(
        404,
        `${provider.name} has no model ${model.modelId}.`,
      );
    }
    if (onClaude(model) && (await this.#claude?.installed()) !== true)
      throw new ProviderError(
        409,
        "Claude Code was not found on this computer. Install it, or say where it is in Preferences, Models & providers.",
      );
    if (
      !this.#needsNoSignIn(provider.id) &&
      (await this.#credentials.read(provider.id)) === undefined
    ) {
      throw new ProviderError(409, `Connect ${provider.name} first.`);
    }
  }

  /** Sets the model new conversations start with. */
  async chooseModel(model: ModelRef): Promise<void> {
    await this.checkModel(model);
    await this.#requireSetting().set(model);
    // Keep the thinking level one the new model supports.
    const thinking = await this.#thinking(model);
    if ((await this.#setting?.thinking()) !== thinking.level) {
      await this.#requireSetting().setThinking(thinking.level);
    }
    this.#log.info(`model set to ${model.provider}/${model.modelId}`);
    await this.#changed();
  }

  /** Forget a provider's credential. If the conversation used it, it goes back to the default model. */
  async disconnect(providerId: string): Promise<void> {
    const provider = this.#provider(providerId);
    if (this.#needsNoSignIn(provider.id)) {
      throw new ProviderError(409, `${provider.name} is built in.`);
    }
    await this.models.logout(provider.id);
    this.onCredential(provider.id);
    if ((await this.currentModel()).provider === provider.id) {
      await this.#requireSetting().set(this.#default);
    }
    await this.#requireSetting().forget(provider.id);
    this.#log.info(`disconnected provider ${provider.id}`);
    await this.#changed();
  }

  /** Start signing in to a provider. One sign-in runs at a time: a new one cancels the last. */
  async startLogin(providerId: string, method: AuthType): Promise<LoginState> {
    const provider = this.#provider(providerId);
    if (this.#needsNoSignIn(provider.id)) {
      throw new ProviderError(409, `${provider.name} needs no sign-in.`);
    }
    const supported =
      method === "oauth"
        ? provider.auth.oauth !== undefined
        : provider.auth.apiKey?.login !== undefined;
    if (!supported) {
      throw new ProviderError(
        400,
        `${provider.name} has no ${method === "oauth" ? "sign-in" : "API key"} option.`,
      );
    }
    return this.logins.start(provider, method);
  }

  close(): void {
    this.logins.cancelActive();
    this.#clients.clear();
  }

  #needsNoSignIn(id: string): boolean {
    return this.#builtin.has(id) || id === this.#claude?.provider.id;
  }

  #provider(id: string): Provider {
    const provider = this.models.getProvider(id);
    if (provider === undefined) {
      throw new ProviderError(404, "No such provider.");
    }
    return provider;
  }

  #requireSetting(): ModelSetting {
    if (this.#setting === undefined) {
      throw new Error("The conversation is not open yet.");
    }
    return this.#setting;
  }

  async #changed(): Promise<void> {
    if (this.#clients.size === 0) return;
    const state = await this.state();
    for (const send of this.#clients) send(state);
  }
}

/**
 * Claude with an API key only. A plan is for Claude Code and Anthropic's own apps, so its sign-in is not offered here:
 * who has one uses it through the installed Claude Code (../claude-code).
 */
const withKeyOnly = (provider: Provider): Provider => {
  const { oauth: _, ...auth } = provider.auth;
  return { ...provider, auth };
};

function infoOf(model: AnyModel): ModelInfo {
  const chat = isModelType(model, "chat");
  return {
    id: model.id,
    name: model.name,
    kind: chat ? "chat" : isModelType(model, "image") ? "image" : "decision",
    reasoning: chat && model.reasoning === true,
    ...("contextWindow" in model && typeof model.contextWindow === "number"
      ? { contextWindow: model.contextWindow }
      : {}),
    images: model.input?.includes("image") === true,
    free: isFreeModel(model.provider, model),
  };
}
