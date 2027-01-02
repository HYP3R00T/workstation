// Workstation's own speech to text: Parakeet, a model of NVIDIA's, run on this computer's processor by the library
// transcribe.cpp. The owner gets the model once. It runs in a process of its own (speech-process.ts), which starts with
// the first sound and ends a while after the last, as it takes a gigabyte of memory. docs/develop/media.md.
import { type ChildProcess, fork } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BuiltInSpeech } from "@workstation/protocol";
import { type Pinned, PinnedFiles } from "../../base/shared/pinned-files.ts";
import { type Engine, type Sound, speechSamples } from "./engine.ts";
import { plainSound } from "./program.ts";
import type { Answer, Ask } from "./speech-process.ts";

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

type Waiting = { done: (text: string) => void; failed: (error: Error) => void };

export class Speech {
  readonly #path: string;
  readonly #files: PinnedFiles;
  readonly #program: string;
  readonly #restMs: number;
  readonly #runs: boolean;
  #child: ChildProcess | undefined;
  #waiting = new Map<number, Waiting>();
  #asked = 0;
  #rest: NodeJS.Timeout | undefined;

  constructor(
    folder: string,
    {
      model = MODEL,
      program = PROCESS,
      restMs = REST_MS,
      platform = `${process.platform}-${process.arch}`,
    }: Options = {},
  ) {
    this.#path = join(folder, model.name);
    this.#files = new PinnedFiles(folder, [model]);
    this.#program = program;
    this.#restMs = restMs;
    this.#runs = RUNS_ON.has(platform);
  }

  /** How the model stands; undefined where it does not run. */
  state(): BuiltInSpeech | undefined {
    return this.#runs
      ? { on: this.#files.there, ...this.#files.state() }
      : undefined;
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

  /** Ends the process; what it was hearing fails. */
  close(): void {
    clearTimeout(this.#rest);
    this.#child?.kill();
    this.#ended(this.#child, "It was stopped.");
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
    const child = this.#start();
    const n = ++this.#asked;
    const stop = () => {
      if (child.connected) child.send({ stop: n } satisfies Ask);
      this.#waiting.get(n)?.failed(new Error("It was stopped."));
    };
    signal.addEventListener("abort", stop, { once: true });
    // While someone waits for it, Core does not end.
    child.channel?.ref();
    try {
      return await new Promise<string>((done, failed) => {
        this.#waiting.set(n, { done, failed });
        child.send({ n, samples } satisfies Ask, (error) => {
          if (error !== null) failed(error);
        });
      });
    } finally {
      signal.removeEventListener("abort", stop);
      this.#waiting.delete(n);
      if (this.#waiting.size === 0) {
        child.channel?.unref();
        this.#restSoon();
      }
    }
  }

  #start(): ChildProcess {
    clearTimeout(this.#rest);
    if (this.#child !== undefined) return this.#child;
    const child = fork(this.#program, [this.#path], {
      // Sound goes over as it is, not as text.
      serialization: "advanced",
      execArgv: [],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    child.on("message", (answer: Answer) => {
      const waiting = this.#waiting.get(answer.n);
      if ("text" in answer) waiting?.done(answer.text);
      else waiting?.failed(new Error(answer.problem));
    });
    child.on("error", (error) => this.#ended(child, error.message));
    child.on("exit", () => this.#ended(child, "It stopped by itself."));
    child.unref();
    child.channel?.unref();
    this.#child = child;
    return child;
  }

  #ended(child: ChildProcess | undefined, why: string): void {
    if (child === undefined || this.#child !== child) return;
    this.#child = undefined;
    for (const { failed } of this.#waiting.values()) failed(new Error(why));
  }

  #restSoon(): void {
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => this.close(), this.#restMs);
    this.#rest.unref();
  }
}
