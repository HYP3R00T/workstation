// Signing in to an MCP server in the person's own browser. Tokens stay in Core's folder on this computer, which agents
// cannot read.
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type { Logger } from "../../../base/logging/logger.ts";
import { given } from "../../../base/shared/given.ts";
import { writePrivateFile } from "../../../base/storage/home.ts";
import { asRecord, readOrSetAside } from "../../../base/storage/json-file.ts";
import {
  completeMcpSignIn,
  createMcpAuthProvider,
  listenForLoopbackSignIn,
  type McpOAuthServerStore,
  type McpOAuthSettings,
  type McpOAuthState,
  type OAuthChallenge,
  startMcpSignIn,
  waitForLoopbackSignIn,
} from "../../../models/engine/mcp.ts";
import { fetchFor } from "../../../safety/fence/network.ts";
import { fill, type ServerFile } from "./file.ts";

const CLIENT = "Workstation";
const WAIT_MS = 10 * 60_000;

type HttpFile = Extract<ServerFile, { kind: "http" }>;

export class SignIns {
  readonly #file: string | undefined;
  #states: Record<string, McpOAuthState> = {};
  #saving: Promise<void> = Promise.resolve();
  readonly #locks = new Map<string, Promise<unknown>>();
  /** What each server said it wants, from its last refusal. */
  readonly #challenges = new Map<string, OAuthChallenge>();
  /** The sign-ins waiting for the person. */
  readonly #waiting = new Map<string, AbortController>();

  private constructor(file: string | undefined) {
    this.#file = file;
  }

  static async open(file: string | undefined, log: Logger): Promise<SignIns> {
    const found = new SignIns(file);
    if (file !== undefined)
      found.#states = readOrSetAside(file, asRecord<McpOAuthState>, log) ?? {};
    return found;
  }

  /** For the connection: a fresh token at each use, or none before the first sign-in. */
  provider(
    key: string,
    file: HttpFile,
    secrets: Record<string, string>,
    /** Where the work that uses it is. */
    cwd: string,
  ) {
    return createMcpAuthProvider({
      serverUrl: file.config.url,
      store: this.#store(key),
      settings: () => settingsOf(file, secrets),
      clientName: CLIENT,
      fetch: fetchFor(cwd),
      onChallenge: (challenge) => this.#challenges.set(key, challenge),
    });
  }

  /**
   * Whether the person signs in before it is used: it is set up with an app and has no sign-in yet, or it refused the
   * one it had. Some servers, such as Google's, connect and list their tools without one, and refuse only the calls.
   */
  wanted(key: string, file: ServerFile): boolean {
    return (
      file.kind === "http" &&
      (this.#challenges.has(key) ||
        (file.config.oauth !== undefined &&
          this.#states[key]?.tokens === undefined))
    );
  }

  /**
   * Starts a sign-in: the page the person opens, and `done` when they finished there; no page when the kept sign-in
   * could be renewed.
   */
  async start(
    key: string,
    file: HttpFile,
    secrets: Record<string, string>,
    cwd: string,
  ): Promise<{ page?: string; done: Promise<void> }> {
    this.#waiting.get(key)?.abort();
    const stop = new AbortController();
    this.#waiting.set(key, stop);
    const store = this.#store(key);
    const settings = settingsOf(file, secrets);
    const { callback, redirectUrl } = await listenForLoopbackSignIn({
      serverUrl: file.config.url,
      store,
      settings,
    });
    const options = {
      serverUrl: file.config.url,
      store,
      settings,
      redirectUrl,
      clientName: CLIENT,
      fetch: fetchFor(cwd),
      signal: AbortSignal.any([stop.signal, AbortSignal.timeout(WAIT_MS)]),
      ...given({ challenge: this.#challenges.get(key) }),
    };
    try {
      const authorization = await startMcpSignIn(options);
      if (authorization.kind === "authorized") {
        this.#challenges.delete(key);
        await callback.close();
        return { done: Promise.resolve() };
      }
      if (!/^https?:$/.test(new URL(authorization.authorizationUrl).protocol))
        throw new Error("Its sign-in page is not a web page.");
      const finish = async () => {
        try {
          const response = await waitForLoopbackSignIn({
            callback,
            authorization,
            signal: options.signal,
          });
          await completeMcpSignIn({ ...options, authorization, response });
          this.#challenges.delete(key);
        } finally {
          await callback.close();
          if (this.#waiting.get(key) === stop) this.#waiting.delete(key);
        }
      };
      return { page: authorization.authorizationUrl, done: finish() };
    } catch (error) {
      await callback.close();
      throw error;
    }
  }

  async forget(key: string): Promise<void> {
    this.#waiting.get(key)?.abort();
    this.#challenges.delete(key);
    if (this.#states[key] === undefined) return;
    const { [key]: _gone, ...others } = this.#states;
    this.#states = others;
    await this.#save();
  }

  close(): void {
    for (const stop of this.#waiting.values()) stop.abort();
  }

  #store(key: string): McpOAuthServerStore {
    return {
      load: () => this.#states[key],
      save: (state) => {
        this.#states = { ...this.#states, [key]: state };
        return this.#save();
      },
      withRefreshLock: <T>(run: () => Promise<T>): Promise<T> => {
        const next = (this.#locks.get(key) ?? Promise.resolve()).then(run, run);
        this.#locks.set(key, next);
        return next;
      },
    };
  }

  #save(): Promise<void> {
    const file = this.#file;
    if (file === undefined) return Promise.resolve();
    const text = `${JSON.stringify(this.#states)}\n`;
    this.#saving = this.#saving
      .catch(() => {})
      .then(async () => {
        await mkdir(dirname(file), { recursive: true });
        await writePrivateFile(file, text);
      });
    return this.#saving;
  }
}

function settingsOf(
  { config: { oauth = {} } }: HttpFile,
  secrets: Record<string, string>,
): McpOAuthSettings {
  const { clientSecret, authServerMetadataUrl, ...rest } = oauth;
  return {
    ...(rest as McpOAuthSettings),
    ...given({
      clientSecret:
        clientSecret === undefined ? undefined : fill(clientSecret, secrets),
      authServerMetadataUrl:
        authServerMetadataUrl === undefined
          ? undefined
          : new URL(authServerMetadataUrl),
    }),
  };
}
