// Files that Workstation gets once from the web, on the owner's word, and keeps: a model's. Each is pinned by its size and
// hash, and another one than that is refused.
import { createHash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { messageOf } from "./errors.ts";

export type Pinned = {
  name: string;
  url: string;
  bytes: number;
  /** Its SHA-256, or its name in git, which is what the site gives for a small file. */
  hash: { sha256: string } | { git: string };
};

export type PinnedState = {
  /** All of them together. */
  bytes: number;
  /** How much of them is there, from 0 to 1, while they are being got. */
  getting?: number;
  problem?: string;
};

export class PinnedFiles {
  readonly #folder: string;
  readonly #files: readonly Pinned[];
  #getting: AbortController | undefined;
  #done = 0;
  #problem: string | undefined;

  constructor(folder: string, files: readonly Pinned[]) {
    this.#folder = folder;
    this.#files = files;
  }

  /** They are all there. */
  get there(): boolean {
    return this.#files.every(({ name }) =>
      existsSync(join(this.#folder, name)),
    );
  }

  state(): PinnedState {
    const bytes = this.#files.reduce((sum, file) => sum + file.bytes, 0);
    return {
      bytes,
      ...(this.#getting === undefined
        ? {}
        : { getting: Math.min(1, this.#done / bytes) }),
      ...(this.#problem === undefined ? {} : { problem: this.#problem }),
    };
  }

  /** Starts getting them, unless that is under way; how far it is shows in `state`. `got` runs once they are there. */
  start(got: () => void = () => {}): void {
    if (this.#getting !== undefined) return;
    const stop = new AbortController();
    this.#getting = stop;
    this.#done = 0;
    this.#problem = undefined;
    void this.#get(stop.signal)
      .then(got)
      .catch((error: unknown) => {
        if (!stop.signal.aborted)
          this.#problem = `Could not get it: ${messageOf(error)}`;
      })
      .finally(() => {
        if (this.#getting === stop) this.#getting = undefined;
      });
  }

  /** Takes them away, and stops getting them. */
  async remove(): Promise<void> {
    this.#getting?.abort();
    this.#getting = undefined;
    this.#problem = undefined;
    await rm(this.#folder, { recursive: true, force: true });
  }

  async #get(signal: AbortSignal): Promise<void> {
    await mkdir(this.#folder, { recursive: true, mode: 0o700 });
    const parts: [from: string, to: string][] = [];
    for (const file of this.#files) {
      const part = join(this.#folder, `${file.name}.part`);
      await this.#download(file, part, signal);
      parts.push([part, join(this.#folder, file.name)]);
    }
    signal.throwIfAborted();
    for (const [from, to] of parts) await rename(from, to);
  }

  async #download(
    { url, bytes, hash: wanted }: Pinned,
    to: string,
    signal: AbortSignal,
  ): Promise<void> {
    const answer = await fetch(url, { signal });
    if (!answer.ok || answer.body === null)
      throw new Error(`the site answered ${answer.status}`);
    const git = "git" in wanted;
    const hash = createHash(git ? "sha1" : "sha256");
    if (git) hash.update(`blob ${bytes}\0`);
    const file = createWriteStream(to, { mode: 0o600 });
    const closed = new Promise<void>((done, fail) => {
      file.once("close", done);
      file.once("error", fail);
    });
    closed.catch(() => {});
    let size = 0;
    try {
      for await (const chunk of answer.body) {
        size += chunk.length;
        if (size > bytes) throw new Error("it is larger than it should be");
        this.#done += chunk.length;
        hash.update(chunk);
        if (!file.write(chunk))
          await Promise.race([
            new Promise((done) => file.once("drain", done)),
            closed,
          ]);
      }
    } finally {
      file.end();
      await closed;
    }
    if (hash.digest("hex") !== (git ? wanted.git : wanted.sha256))
      throw new Error("it is not the file it should be");
  }
}
