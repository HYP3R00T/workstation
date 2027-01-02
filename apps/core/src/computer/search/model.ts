// Getting the table that search by meaning needs, and taking it away again: only the owner's switch does either.
import type { MeaningSearch } from "@workstation/protocol";
import { type Pinned, PinnedFiles } from "../../base/shared/pinned-files.ts";
import { type Meaning, PIECES, TABLE } from "./meaning.ts";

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
  readonly #meaning: Meaning;
  readonly #files: PinnedFiles;
  /** Takes the vectors away with the table. */
  readonly #cleared: () => void;

  constructor(
    folder: string,
    meaning: Meaning,
    cleared: () => void,
    files = FILES,
  ) {
    this.#meaning = meaning;
    this.#cleared = cleared;
    this.#files = new PinnedFiles(folder, files);
  }

  state(): MeaningSearch {
    return { on: this.#meaning.there, ...this.#files.state() };
  }

  /** Starts getting it, or takes it away; how far it is shows in `state`. */
  async set(on: boolean): Promise<MeaningSearch> {
    if (!on) {
      this.#meaning.forget();
      await this.#files.remove();
      this.#cleared();
    } else if (!this.#meaning.there)
      this.#files.start(() => this.#meaning.forget());
    return this.state();
  }
}
