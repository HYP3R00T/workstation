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

import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import type {
  AnswerLength,
  LoginState,
  ModelInfo,
  ModelOptions,
  ModelRef,
  ProviderInfo,
  ProviderState,
} from "@workstation/protocol";
import { controlsFor } from "../conversation/provider-options.ts";
import type {
  AnyModel,
  AuthContext,
  AuthEvent,
  AuthInteraction,
  AuthPrompt,
  AuthType,
  MutableModels,
  Provider,
} from "../engine/ai.ts";
import {
  clampThinkingLevel,
  getSupportedThinkingLevels,
  isModelType,
  type ModelThinkingLevel,
} from "../engine/ai.ts";
import { builtinModels } from "../engine/ai-providers.ts";
import { isFreeModel } from "../engine/free-models.ts";
import { RequestError } from "../errors.ts";
import type { Logger } from "../logging/logger.ts";
import { FileCredentialStore } from "./credentials.ts";
import { keyPageOf } from "./key-links.ts";
import { OPENAI_DECISIONS, openaiDecisions } from "./openai-decisions.ts";

/** Providers whose auth comes only from other tools' files (AWS profiles, gcloud application default credentials). */
const LEFT_OUT = new Set(["amazon-bedrock", "google-vertex"]);

/** Resolve auth only from Core's own credentials: no environment variables, no files. */
const SEALED_AUTH_CONTEXT: AuthContext = {
  env: async () => undefined,
  fileExists: async () => false,
};

const MAX_ERROR_CHARS = 400;

/** The model and thinking level new conversations start with, which the conversations keep. */
export type ModelSetting = {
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

export type ProviderHostOptions = {
  credentialsPath: string;
  deviceIdPath: string;
  /** Providers that need no sign-in and are always there, such as the stub. The first one's first model is the default. */
  builtin: readonly Provider[];
  /** More providers, for tests. */
  extra?: readonly Provider[];
  log: Logger;
};

export class ProviderError extends RequestError {}

type PendingPrompt = {
  id: string;
  resolve: (value: string) => void;
  reject: (error: Error) => void;
};

type ActiveLogin = {
  state: LoginState;
  abort: AbortController;
  pending: PendingPrompt | undefined;
};

export class ProviderHost {
  readonly models: MutableModels;
  readonly #credentials: FileCredentialStore;
  readonly #builtin: ReadonlySet<string>;
  readonly #default: ModelRef;
  readonly #deviceIdPath: string;
  readonly #log: Logger;
  readonly #clients = new Set<(state: ProviderState) => void>();
  /** Told when a provider is signed in to or disconnected. */
  onCredential: (providerId: string) => void = () => {};
  #setting: ModelSetting | undefined;
  #login: ActiveLogin | undefined;

  private constructor(
    models: MutableModels,
    credentials: FileCredentialStore,
    options: ProviderHostOptions,
  ) {
    this.models = models;
    this.#credentials = credentials;
    this.#builtin = new Set(options.builtin.map((provider) => provider.id));
    const first = options.builtin[0];
    const firstModel = first?.getModels()[0];
    if (first === undefined || firstModel === undefined) {
      throw new Error("ProviderHost needs a built-in provider with a model.");
    }
    this.#default = { provider: first.id, modelId: firstModel.id };
    this.#deviceIdPath = options.deviceIdPath;
    this.#log = options.log;
  }

  static async open(options: ProviderHostOptions): Promise<ProviderHost> {
    const credentials = await FileCredentialStore.open(options.credentialsPath);
    const models = builtinModels({
      credentials,
      authContext: SEALED_AUTH_CONTEXT,
    });
    for (const id of LEFT_OUT) models.deleteProvider(id);
    const openai = models.getProvider("openai");
    for (const provider of [
      ...options.builtin,
      ...(openai === undefined ? [] : [openaiDecisions(openai)]),
      ...(options.extra ?? []),
    ]) {
      models.setProvider(provider);
    }
    return new ProviderHost(models, credentials, options);
  }

  get defaultModel(): ModelRef {
    return this.#default;
  }

  /** Whether the provider is signed in with a subscription, not an API key. */
  async isSubscription(providerId: string): Promise<boolean> {
    return (
      this.models.getProvider(providerId)?.auth.oauth?.isSubscription ===
        true && (await this.#credentials.read(providerId))?.type === "oauth"
    );
  }

  /** Connect the conversation's model setting; done once the conversation is open. */
  attach(setting: ModelSetting): void {
    this.#setting = setting;
  }

  async state(): Promise<ProviderState> {
    const stored = new Map(
      (await this.#credentials.list()).map((info) => [
        info.providerId,
        info.type,
      ]),
    );
    const realConnected = [...stored.keys()].some(
      (id) => !this.#builtin.has(id),
    );
    const providers: ProviderInfo[] = this.models
      .getProviders()
      .map((provider) => {
        const builtin = this.#builtin.has(provider.id);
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
        const connected = stored.get(provider.id);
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
          ...(keyPageOf(provider.id) === undefined ||
          !methods.some((m) => m.type === "api_key")
            ? {}
            : { keyUrl: keyPageOf(provider.id) }),
        };
      })
      // The built-in model is for before any real provider is connected; then it leaves the lists.
      .filter((info) =>
        info.builtin ? !realConnected : info.methods.length > 0,
      )
      .sort(
        (a, b) =>
          Number(b.builtin) - Number(a.builtin) ||
          Number(b.connected !== undefined) -
            Number(a.connected !== undefined) ||
          a.name.localeCompare(b.name),
      );
    const login = this.#login?.state;
    const model = await this.currentModel();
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
    if (
      !this.#builtin.has(provider.id) &&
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
    if (this.#builtin.has(provider.id)) {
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
    if (this.#builtin.has(provider.id)) {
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
    this.#cancelActive();
    const login: ActiveLogin = {
      state: {
        id: randomUUID(),
        provider: provider.id,
        method,
        status: "running",
      },
      abort: new AbortController(),
      pending: undefined,
    };
    this.#login = login;
    const isActive = () => this.#login === login;
    const changed = () => {
      if (isActive()) void this.#changed();
    };

    const interaction: AuthInteraction = {
      signal: login.abort.signal,
      prompt: (prompt: AuthPrompt) =>
        new Promise<string>((resolve, reject) => {
          const id = randomUUID();
          login.pending = { id, resolve, reject };
          login.state.prompt = {
            id,
            kind: prompt.type,
            message: prompt.message,
            ...("placeholder" in prompt && prompt.placeholder !== undefined
              ? { placeholder: prompt.placeholder }
              : {}),
            ...(prompt.type === "select"
              ? { options: prompt.options.map((option) => ({ ...option })) }
              : {}),
          };
          prompt.signal?.addEventListener(
            "abort",
            () => {
              if (login.pending?.id !== id) return;
              login.pending = undefined;
              delete login.state.prompt;
              reject(new Error("The question was withdrawn."));
              changed();
            },
            { once: true },
          );
          changed();
        }),
      notify: (event: AuthEvent) => {
        applyEvent(login.state, event);
        changed();
      },
    };

    this.#log.info(`signing in to provider ${provider.id} (${method})`);
    this.models
      .login(provider.id, method, interaction, {
        getDeviceId: () => this.#deviceId(),
      })
      .then(
        () => {
          this.onCredential(provider.id);
          finish(login, "done");
          this.#log.info(`signed in to provider ${provider.id}`);
        },
        (error: unknown) => {
          if (login.abort.signal.aborted) {
            finish(login, "cancelled");
            this.#log.info(`sign-in to provider ${provider.id} cancelled`);
            return;
          }
          const message =
            error instanceof Error ? error.message : String(error);
          finish(login, "failed", redact(message).slice(0, MAX_ERROR_CHARS));
          this.#log.warn(`sign-in to provider ${provider.id} failed`, {
            error,
          });
        },
      )
      .finally(changed);
    await this.#changed();
    return structuredClone(login.state);
  }

  answer(loginId: string, promptId: string, value: string): void {
    const login = this.#activeLogin(loginId);
    const pending = login.pending;
    if (pending === undefined || pending.id !== promptId) {
      throw new ProviderError(409, "That question is no longer open.");
    }
    login.pending = undefined;
    delete login.state.prompt;
    pending.resolve(value);
    void this.#changed();
  }

  cancel(loginId: string): void {
    this.#activeLogin(loginId);
    this.#cancelActive();
    void this.#changed();
  }

  /** Clear a finished sign-in from the state. */
  dismiss(loginId: string): void {
    if (this.#login?.state.id !== loginId) {
      throw new ProviderError(404, "No such sign-in.");
    }
    if (this.#login.state.status === "running") {
      throw new ProviderError(409, "The sign-in is still running.");
    }
    this.#login = undefined;
    void this.#changed();
  }

  close(): void {
    this.#cancelActive();
    this.#clients.clear();
  }

  #cancelActive(): void {
    const login = this.#login;
    if (login === undefined || login.state.status !== "running") return;
    login.abort.abort();
    login.pending?.reject(new Error("The sign-in was cancelled."));
    login.pending = undefined;
    finish(login, "cancelled");
  }

  #activeLogin(loginId: string): ActiveLogin {
    const login = this.#login;
    if (login === undefined || login.state.id !== loginId) {
      throw new ProviderError(404, "No such sign-in.");
    }
    if (login.state.status !== "running") {
      throw new ProviderError(409, "The sign-in has ended.");
    }
    return login;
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

  /** The stable ID of this install, made on first use; some sign-ins send it to the provider. */
  #deviceId(): string {
    try {
      const id = readFileSync(this.#deviceIdPath, "utf8").trim();
      if (id !== "") return id;
    } catch {}
    const id = randomUUID();
    writeFileSync(this.#deviceIdPath, `${id}\n`, { mode: 0o600 });
    return id;
  }

  async #changed(): Promise<void> {
    if (this.#clients.size === 0) return;
    const state = await this.state();
    for (const send of this.#clients) send(state);
  }
}

/** Hide anything shaped like a token or key in an error a provider's sign-in gave, before it is shown or kept. */
export function redact(text: string): string {
  return text.replace(/[A-Za-z0-9_\-.~+/=]{24,}/g, "[hidden]");
}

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

function applyEvent(state: LoginState, event: AuthEvent): void {
  switch (event.type) {
    case "auth_url":
      state.authUrl = {
        url: event.url,
        ...(event.instructions === undefined
          ? {}
          : { instructions: event.instructions }),
      };
      return;
    case "device_code":
      state.deviceCode = {
        userCode: event.userCode,
        verificationUri: event.verificationUri,
        ...(event.expiresInSeconds === undefined
          ? {}
          : { expiresAt: Date.now() + event.expiresInSeconds * 1000 }),
      };
      return;
    case "info":
      state.message = event.message;
      if (event.links !== undefined) {
        state.links = event.links.map((link) => ({ ...link }));
      }
      return;
    case "progress":
      state.message = event.message;
      return;
  }
}

function finish(
  login: ActiveLogin,
  status: LoginState["status"],
  error?: string,
): void {
  if (login.state.status !== "running") return;
  login.state.status = status;
  delete login.state.prompt;
  if (error !== undefined) login.state.error = error;
}
