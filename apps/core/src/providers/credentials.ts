// Model-provider credentials, kept by Core alone in `core/credentials.json` (owner-only).
//
// This is the store Pi's provider layer asks for (`CredentialStore`): one credential per provider ID, written only
// through `modify`, which runs one change at a time so a token refresh and a new sign-in cannot overwrite each other.
// Nothing here is ever sent to a browser or written to a log; the web app learns only which kind is stored.
import { readFile } from "node:fs/promises";
import { baseProvider } from "@workstation/protocol";
import type {
  Credential,
  CredentialInfo,
  CredentialStore,
} from "../engine/ai.ts";
import { writePrivateFile } from "../storage/home.ts";

type FileShape = {
  version: 1;
  credentials: Record<string, Credential>;
};

export class FileCredentialStore implements CredentialStore {
  readonly #path: string;
  readonly #credentials: Map<string, Credential>;
  /** Every change, in order: the file is written after each. */
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(path: string, credentials: Map<string, Credential>) {
    this.#path = path;
    this.#credentials = credentials;
  }

  static async open(path: string): Promise<FileCredentialStore> {
    const text = await readFile(path, "utf8").catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    });
    const credentials = new Map<string, Credential>();
    if (text !== undefined) {
      const parsed = JSON.parse(text) as Partial<FileShape>;
      for (const [id, credential] of Object.entries(parsed.credentials ?? {})) {
        if (credential?.type === "oauth" || credential?.type === "api_key") {
          credentials.set(id, credential);
        }
      }
    }
    return new FileCredentialStore(path, credentials);
  }

  async read(providerId: string): Promise<Credential | undefined> {
    return this.#usable(providerId);
  }

  async list(): Promise<readonly CredentialInfo[]> {
    return [...this.#credentials].flatMap(([providerId, { type }]) =>
      this.#usable(providerId) === undefined ? [] : [{ providerId, type }],
    );
  }

  modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
  ): Promise<Credential | undefined> {
    return this.#enqueue(async () => {
      const next = await fn(this.#usable(providerId));
      if (next !== undefined) {
        this.#credentials.set(providerId, next);
        await this.#save();
      }
      return this.#usable(providerId);
    });
  }

  delete(providerId: string): Promise<void> {
    return this.#enqueue(async () => {
      if (this.#credentials.delete(providerId)) await this.#save();
    });
  }

  /** Not a Claude plan's sign-in, which an earlier version stored: Workstation has Claude by API key only. */
  #usable(providerId: string): Credential | undefined {
    const found = this.#credentials.get(providerId);
    return found?.type === "oauth" && baseProvider(providerId) === "anthropic"
      ? undefined
      : found;
  }

  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task);
    this.#queue = run.catch(() => {});
    return run;
  }

  async #save(): Promise<void> {
    const shape: FileShape = {
      version: 1,
      credentials: Object.fromEntries(this.#credentials),
    };
    await writePrivateFile(this.#path, `${JSON.stringify(shape, null, 2)}\n`);
  }
}
