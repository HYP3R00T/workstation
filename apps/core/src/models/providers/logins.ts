// Signing in to a provider: one sign-in at a time, with the questions the provider asks on the way and how it ended.

import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import type { LoginState } from "@workstation/protocol";
import type { Logger } from "../../base/logging/logger.ts";
import { RequestError } from "../../base/shared/errors.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import type {
  AuthEvent,
  AuthInteraction,
  AuthPrompt,
  AuthType,
  MutableModels,
  Provider,
} from "../engine/ai.ts";

const MAX_ERROR_CHARS = 400;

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

/** Hide anything shaped like a token or key in an error a provider's sign-in gave, before it is shown or kept. */
export function redact(text: string): string {
  return text.replace(/[A-Za-z0-9_\-.~+/=]{24,}/g, "[hidden]");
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

export function finish(
  login: ActiveLogin,
  status: LoginState["status"],
  error?: string,
): void {
  if (login.state.status !== "running") return;
  login.state.status = status;
  delete login.state.prompt;
  if (error !== undefined) login.state.error = error;
}

type LoginOptions = {
  models: MutableModels;
  /** Where the stable ID of this install is kept. */
  deviceIdPath: string;
  log: Logger;
  /** Tells clients that the sign-in changed. */
  changed: () => Promise<void>;
  /** A provider was signed in to. */
  connected: (providerId: string) => void;
};

/** The one sign-in that can run at a time, as the web app shows it. */
export class Logins {
  readonly #options: LoginOptions;
  readonly #log: Logger;
  #login: ActiveLogin | undefined;

  constructor(options: LoginOptions) {
    this.#options = options;
    this.#log = options.log;
  }

  get state(): LoginState | undefined {
    return this.#login?.state;
  }

  /** Starts signing in to a provider; a new sign-in cancels the last. */
  async start(provider: Provider, method: AuthType): Promise<LoginState> {
    this.cancelActive();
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
      if (isActive()) this.#tell();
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
    const done = this.#options.models
      .login(provider.id, method, interaction, {
        getDeviceId: () => this.#deviceId(),
      })
      .then(
        () => {
          this.#options.connected(provider.id);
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
    inBackground(done, this.#log, `finish the sign-in to ${provider.id}`);
    await this.#options.changed();
    return structuredClone(login.state);
  }

  /** Whoever shows the sign-in hears how it stands. */
  #tell(): void {
    inBackground(
      this.#options.changed(),
      this.#log,
      "tell how the sign-in stands",
    );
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
    this.#tell();
  }

  cancel(loginId: string): void {
    this.#activeLogin(loginId);
    this.cancelActive();
    this.#tell();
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
    this.#tell();
  }

  /** Ends the sign-in running now, if there is one. */
  cancelActive(): void {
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

  /** The stable ID of this install, made on first use; some sign-ins send it to the provider. */
  #deviceId(): string {
    try {
      const id = readFileSync(this.#options.deviceIdPath, "utf8").trim();
      if (id !== "") return id;
    } catch {}
    const id = randomUUID();
    writeFileSync(this.#options.deviceIdPath, `${id}\n`, { mode: 0o600 });
    return id;
  }
}
