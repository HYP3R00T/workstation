// Getting the table that search by meaning needs, and taking it away again: only the owner's switch does either. The
// files are pinned: another one than these is refused.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { MeaningSearch } from "@workstation/protocol";
import { type Meaning, PIECES, TABLE } from "./meaning.ts";

type Pinned = {
  name: string;
  url: string;
  bytes: number;
  /** Its SHA-256, or its name in git, which is what the site gives for a small file. */
  hash: { sha256: string } | { git: string };
};

const FROM =
  "https://huggingface.co/minishlab/potion-base-8M/resolve/bf8b056651a2c21b8d2565580b8569da283cab23";
const FILES: readonly Pinned[] = [
  {
    name: PIECES,
    url: `${FROM}/tokenizer.json`,
    bytes: 683_666,
    hash: { git: "3e511f68ccf95c33b9ffd214a94c6d25bdb3034f" },
  },
  {
    name: TABLE,
    url: `${FROM}/model.safetensors`,
    bytes: 30_236_760,
    hash: {
      sha256:
        "f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2",
    },
  },
];

export class MeaningModel {
  readonly #folder: string;
  readonly #meaning: Meaning;
  readonly #files: readonly Pinned[];
  /** Takes the vectors away with the table. */
  readonly #cleared: () => void;
  #getting: AbortController | undefined;
  #done = 0;
  #problem: string | undefined;

  constructor(
    folder: string,
    meaning: Meaning,
    cleared: () => void,
    files = FILES,
  ) {
    this.#folder = folder;
    this.#meaning = meaning;
    this.#cleared = cleared;
    this.#files = files;
  }

  state(): MeaningSearch {
    const bytes = this.#files.reduce((sum, file) => sum + file.bytes, 0);
    return {
      on: this.#meaning.there,
      bytes,
      ...(this.#getting === undefined
        ? {}
        : { getting: Math.min(1, this.#done / bytes) }),
      ...(this.#problem === undefined ? {} : { problem: this.#problem }),
    };
  }

  /** Starts getting it, or takes it away; how far it is shows in `state`. */
  async set(on: boolean): Promise<MeaningSearch> {
    this.#problem = undefined;
    if (!on) {
      this.#getting?.abort();
      this.#getting = undefined;
      this.#meaning.forget();
      await rm(this.#folder, { recursive: true, force: true });
      this.#cleared();
    } else if (!this.#meaning.there && this.#getting === undefined) {
      const stop = new AbortController();
      this.#getting = stop;
      this.#done = 0;
      void this.#get(stop.signal)
        .catch((error: unknown) => {
          if (!stop.signal.aborted)
            this.#problem = `Could not get it: ${error instanceof Error ? error.message : String(error)}`;
        })
        .finally(() => {
          if (this.#getting === stop) this.#getting = undefined;
        });
    }
    return this.state();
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
    this.#meaning.forget();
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
