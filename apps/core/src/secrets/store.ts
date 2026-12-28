// Secrets: values the owner saves by name (GITHUB_TOKEN) for agents to use without seeing them. Core alone keeps them,
// encrypted with AES-256-GCM under a key of their own in `core/secrets.key` (owner-only), in `core/secrets.json`. A
// value is written, replaced or removed, never read back: the web app learns only names and dates. Agents get them
// as environment variables in `bash`, and every tool result has their values masked before the model sees it. A secret
// may belong to one project: that project's conversations get it, over a machine-wide one of the same name.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { SecretInfo } from "@workstation/protocol";
import { RequestError } from "../shared/errors.ts";
import { writePrivateFile } from "../storage/home.ts";
import {
  asList,
  asObject,
  DamagedFile,
  readOrStop,
  textOf,
} from "../storage/json-file.ts";

/** UPPER_CASE, as an environment variable. */
export const SECRET_NAME = /^[A-Z][A-Z0-9_]{0,63}$/;

type Stored = SecretInfo & { iv: string; tag: string; data: string };
type FileShape = { version: 1; secrets: Stored[] };

class SecretError extends RequestError {}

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
    const stored = textOf(keyPath);
    let key =
      stored === undefined ? undefined : Buffer.from(stored.trim(), "base64");
    // Without the key no secret opens again, so another one never takes its place.
    if (key !== undefined && key.length !== 32) throw new DamagedFile(keyPath);
    const secrets = readOrStop(path, (value) =>
      asList<Stored>(asObject<FileShape>(value).secrets ?? []),
    );
    if (key === undefined) {
      key = randomBytes(32);
      await writePrivateFile(keyPath, `${key.toString("base64")}\n`);
    }
    return new SecretStore(path, key, secrets ?? []);
  }

  /** Names and dates by name, of the machine's secrets or of one project's; never values. */
  list(project?: string): SecretInfo[] {
    return this.#secrets
      .filter((item) => item.project === project)
      .map(({ name, createdAt, updatedAt }) => ({
        name,
        createdAt,
        updatedAt,
        ...(project === undefined ? {} : { project }),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The names a conversation in `project` gets. */
  names(project?: string): string[] {
    return Object.keys(this.values(project)).sort();
  }

  /** The values a conversation in `project` gets by name: the machine's, then the project's over them. */
  values(project?: string): Record<string, string> {
    const machine = this.#secrets.filter((item) => item.project === undefined);
    const own =
      project === undefined
        ? []
        : this.#secrets.filter((item) => item.project === project);
    return Object.fromEntries(
      [...machine, ...own].map((item) => [item.name, this.#open(item)]),
    );
  }

  /** Every value of every scope, each under its name, for masking tool results. */
  allValues(): Record<string, string> {
    const all: Record<string, string> = {};
    for (const item of this.#secrets) {
      const key =
        item.project === undefined || all[item.name] === undefined
          ? item.name
          : `${item.name}#${item.project}`;
      all[key] = this.#open(item);
    }
    return all;
  }

  /** Removes the secrets of a project that is gone. */
  removeProject(project: string): Promise<void> {
    return this.#change(() => {
      this.#secrets = this.#secrets.filter((item) => item.project !== project);
    });
  }

  /** Called after every change. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Saves `value` under `name`, replacing any value it had. */
  async set(
    name: string,
    value: string,
    project?: string,
  ): Promise<SecretInfo> {
    checkName(name);
    if (value === "") throw new SecretError(400, "Give the secret a value.");
    return this.#change(() => {
      const now = Date.now();
      const same = (item: Stored) =>
        item.name === name && item.project === project;
      const old = this.#secrets.find(same);
      const sealed = this.#seal(value);
      const next: Stored = {
        name,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        ...(project === undefined ? {} : { project }),
        ...sealed,
      };
      this.#secrets = [...this.#secrets.filter((item) => !same(item)), next];
      return info(next);
    });
  }

  async rename(
    from: string,
    to: string,
    project?: string,
  ): Promise<SecretInfo> {
    checkName(to);
    return this.#change(() => {
      const scoped = (name: string) => (item: Stored) =>
        item.name === name && item.project === project;
      const old = this.#secrets.find(scoped(from));
      if (old === undefined) throw new SecretError(404, `No secret ${from}.`);
      if (from !== to && this.#secrets.some(scoped(to)))
        throw new SecretError(409, `A secret named ${to} already exists.`);
      const next = { ...old, name: to, updatedAt: Date.now() };
      this.#secrets = this.#secrets.map((item) => (item === old ? next : item));
      return info(next);
    });
  }

  remove(name: string, project?: string): Promise<void> {
    return this.#change(() => {
      const same = (item: Stored) =>
        item.name === name && item.project === project;
      if (!this.#secrets.some(same))
        throw new SecretError(404, `No secret ${name}.`);
      this.#secrets = this.#secrets.filter((item) => !same(item));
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

function info({ name, createdAt, updatedAt, project }: Stored): SecretInfo {
  return {
    name,
    createdAt,
    updatedAt,
    ...(project === undefined ? {} : { project }),
  };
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
