// Secrets: values the owner saves by name (GITHUB_TOKEN) for agents to use without seeing them. Core alone keeps them,
// encrypted with AES-256-GCM under a key of their own in `core/secrets.key` (owner-only), in `core/secrets.json`. A
// value is written, replaced or removed, never read back: the web app learns only names and dates. Agents get them
// as environment variables in `bash`, and every tool result has their values masked before the model sees it.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { SecretInfo } from "@workstation/protocol";
import { writePrivateFile } from "../storage/home.ts";

/** UPPER_CASE, as an environment variable. */
export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

type Stored = SecretInfo & { iv: string; tag: string; data: string };
type FileShape = { version: 1; secrets: Stored[] };

export class SecretError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export class SecretStore {
  readonly #path: string;
  readonly #key: Buffer;
  #secrets: Stored[];
  readonly #listeners = new Set<() => void>();
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(path: string, key: Buffer, secrets: Stored[]) {
    this.#path = path;
    this.#key = key;
    this.#secrets = secrets;
  }

  static async open(path: string, keyPath: string): Promise<SecretStore> {
    const stored = await readFile(keyPath, "utf8").catch(() => undefined);
    let key =
      stored === undefined ? undefined : Buffer.from(stored.trim(), "base64");
    if (key === undefined || key.length !== 32) {
      key = randomBytes(32);
      await writePrivateFile(keyPath, `${key.toString("base64")}\n`);
    }
    const text = await readFile(path, "utf8").catch(() => undefined);
    const parsed =
      text === undefined ? undefined : (JSON.parse(text) as Partial<FileShape>);
    return new SecretStore(path, key, parsed?.secrets ?? []);
  }

  /** Names and dates, newest change first; never values. */
  list(): SecretInfo[] {
    return this.#secrets
      .map(({ name, createdAt, updatedAt }) => ({ name, createdAt, updatedAt }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  names(): string[] {
    return this.list().map((item) => item.name);
  }

  /** Every value by name, for the shell's environment and for masking. */
  values(): Record<string, string> {
    return Object.fromEntries(
      this.#secrets.map((item) => [item.name, this.#open(item)]),
    );
  }

  /** Called after every change. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Saves `value` under `name`, replacing any value it had. */
  async set(name: string, value: string): Promise<SecretInfo> {
    checkName(name);
    if (value === "") throw new SecretError(400, "Give the secret a value.");
    return this.#change(() => {
      const now = Date.now();
      const old = this.#secrets.find((item) => item.name === name);
      const sealed = this.#seal(value);
      const next: Stored = {
        name,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        ...sealed,
      };
      this.#secrets = [
        ...this.#secrets.filter((item) => item.name !== name),
        next,
      ];
      return { name, createdAt: next.createdAt, updatedAt: now };
    });
  }

  async rename(from: string, to: string): Promise<SecretInfo> {
    checkName(to);
    return this.#change(() => {
      const old = this.#secrets.find((item) => item.name === from);
      if (old === undefined) throw new SecretError(404, `No secret ${from}.`);
      if (from !== to && this.#secrets.some((item) => item.name === to))
        throw new SecretError(409, `A secret named ${to} already exists.`);
      const next = { ...old, name: to, updatedAt: Date.now() };
      this.#secrets = this.#secrets.map((item) =>
        item.name === from ? next : item,
      );
      return { name: to, createdAt: next.createdAt, updatedAt: next.updatedAt };
    });
  }

  remove(name: string): Promise<void> {
    return this.#change(() => {
      if (!this.#secrets.some((item) => item.name === name))
        throw new SecretError(404, `No secret ${name}.`);
      this.#secrets = this.#secrets.filter((item) => item.name !== name);
    });
  }

  #change<T>(apply: () => T): Promise<T> {
    const next = this.#queue.then(async () => {
      const before = this.#secrets;
      let result: T;
      try {
        result = apply();
        const file: FileShape = { version: 1, secrets: this.#secrets };
        await writePrivateFile(
          this.#path,
          `${JSON.stringify(file, null, 2)}\n`,
        );
      } catch (error) {
        this.#secrets = before;
        throw error;
      }
      for (const listener of this.#listeners) listener();
      return result;
    });
    this.#queue = next.catch(() => undefined);
    return next;
  }

  #seal(value: string): { iv: string; tag: string; data: string } {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.#key, iv);
    const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return {
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      data: data.toString("base64"),
    };
  }

  #open(item: Stored): string {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.#key,
      Buffer.from(item.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(item.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(item.data, "base64")),
      decipher.final(),
    ]).toString("utf8");
  }
}

function checkName(name: string): void {
  if (!SECRET_NAME.test(name))
    throw new SecretError(
      400,
      "A secret's name is UPPER_CASE letters, digits and underscores, starting with a letter, such as GITHUB_TOKEN.",
    );
}

/** `text` with every secret's value replaced by `[secret NAME]`, longest values first. Values under 4 characters are left. */
export function maskSecrets(
  text: string,
  values: Readonly<Record<string, string>>,
): string {
  let masked = text;
  const entries = Object.entries(values)
    .filter(([, value]) => value.length >= 4)
    .sort((a, b) => b[1].length - a[1].length);
  for (const [name, value] of entries)
    masked = masked.split(value).join(`[secret ${name}]`);
  return masked;
}
