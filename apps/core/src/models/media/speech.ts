// Workstation's own speech to text: Parakeet, a model of NVIDIA's, run on this computer by the library transcribe.cpp, on
// the graphics card where that is quicker (speech-card.ts) and on the processor otherwise. The owner gets the model once.
// It runs in a process of its own (speech-worker.ts), as it takes up to a gigabyte of memory. docs/develop/media.md.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BuiltInSpeech } from "@workstation/protocol";
import { type Pinned, PinnedFiles } from "../../base/shared/pinned-files.ts";
import { type Engine, type Sound, speechSamples } from "./engine.ts";
import { plainSound } from "./program.ts";
import { SpeechOnCard } from "./speech-card.ts";
import { SpeechWorker } from "./speech-worker.ts";

/** Its id among the engines. */
export const BUILT_IN = "built-in";

const MODEL: Pinned = {
  name: "parakeet-unified-en-0.6b-Q4_K_M.gguf",
  url: "https://huggingface.co/handy-computer/parakeet-unified-en-0.6b-gguf/resolve/843b1b175ace04f5a89d379c79e2518c0d065b25/parakeet-unified-en-0.6b-Q4_K_M.gguf",
  bytes: 477_274_496,
  hash: {
    sha256: "a8bf3de2b393bd14ead5a858c3748d5e3b07a20fdeabdd3b498fba4f463fa929",
  },
};
/** The computers the library is compiled for. */
const RUNS_ON = new Set([
  "linux-x64",
  "linux-arm64",
  "darwin-arm64",
  "darwin-x64",
  "win32-x64",
]);
/** How long the model stays in memory after it was last used. */
const REST_MS = 5 * 60_000;
const PROCESS = fileURLToPath(new URL("./speech-process.ts", import.meta.url));

type Options = {
  model?: Pinned;
  /** The program that hears; a stand-in in tests. */
  program?: string;
  restMs?: number;
  platform?: string;
};

export class Speech {
  readonly #files: PinnedFiles;
  readonly #runs: boolean;
  readonly #processor: SpeechWorker;
  readonly #card: SpeechOnCard;

  constructor(
    folder: string,
    {
      model = MODEL,
      program = PROCESS,
      restMs = REST_MS,
      platform = `${process.platform}-${process.arch}`,
    }: Options = {},
  ) {
    const options = { path: join(folder, model.name), restMs };
    this.#files = new PinnedFiles(folder, [model]);
    this.#processor = new SpeechWorker(program, options);
    this.#card = new SpeechOnCard(program, this.#processor, options);
    this.#runs = RUNS_ON.has(platform);
  }

  /** How the model stands; undefined where it does not run. */
  state(): BuiltInSpeech | undefined {
    if (!this.#runs) return undefined;
    const card = this.#card.state();
    return {
      on: this.#files.there,
      ...this.#files.state(),
      ...(card === undefined ? {} : { card }),
    };
  }

  /** Starts getting the model, or takes it away; how far it is shows in `state`. */
  async set(on: boolean): Promise<void> {
    if (!on) {
      this.close();
      await this.#files.remove();
    } else if (!this.#files.there) this.#files.start();
  }

  /** The engine, once its model is there. */
  engine(): Engine | undefined {
    if (!this.#runs || !this.#files.there) return undefined;
    return {
      id: BUILT_IN,
      name: "Built in",
      hears: {
        free: true,
        run: async (sound, { language, signal }) => {
          if (language !== undefined && !/^en\b/i.test(language))
            throw new Error("It understands only English.");
          return { text: await this.#hear(sound, signal) };
        },
      },
    };
  }

  /** Ends the processes; what they were hearing fails. */
  close(): void {
    this.#card.close();
    this.#processor.close();
  }

  async #hear(sound: Sound, signal: AbortSignal): Promise<string> {
    let samples = speechSamples(sound);
    if (samples === undefined) {
      const plain = await plainSound(sound, signal);
      samples = plain === undefined ? undefined : speechSamples(plain);
    }
    if (samples === undefined)
      throw new Error("It could not read this sound. Is ffmpeg installed?");
    signal.throwIfAborted();
    const text = await this.#card.hear(samples, signal);
    if (text !== undefined) return text;
    const heard = await this.#processor.ask({ samples }, signal);
    void this.#card.tryOut();
    return heard;
  }
}
