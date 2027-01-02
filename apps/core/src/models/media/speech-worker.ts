// One process that holds the speech model, on the processor or on a graphics card (speech-process.ts): it starts with the
// first sound, and ends a while after the last.
import { type ChildProcess, fork } from "node:child_process";
import type { Answer, Ask, Device } from "./speech-process.ts";

/** What was said, and the graphics card that it ran on; none for the processor. */
export type Heard = { text: string; card?: string };
type Waiting = { done: (heard: Heard) => void; failed: (error: Error) => void };
type Work = { samples: Uint8Array } | { noise: number };

const started = (program: string, args: string[]): ChildProcess => {
  const child = fork(program, args, {
    // Sound goes over as it is, not as text.
    serialization: "advanced",
    execArgv: [],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  child.unref();
  child.channel?.unref();
  return child;
};

/** The graphics cards that the library can use; none where it finds none, or a driver is missing or broken. */
export function findCards(program: string, waitMs = 20_000): Promise<Device[]> {
  return new Promise((done) => {
    const child = started(program, [""]);
    const end = (cards: Device[]) => {
      clearTimeout(late);
      child.kill();
      done(cards);
    };
    const late = setTimeout(() => end([]), waitMs);
    late.unref();
    child.on("message", (answer: Answer) => {
      if ("cards" in answer) end(answer.cards);
    });
    child.on("error", () => end([]));
    child.on("exit", () => end([]));
  });
}

export class SpeechWorker {
  readonly #program: string;
  readonly #args: string[];
  readonly #restMs: number;
  #child: ChildProcess | undefined;
  #waiting = new Map<number, Waiting>();
  #asked = 0;
  #rest: NodeJS.Timeout | undefined;

  /** `card`: the graphics card's id, or none for the processor. */
  constructor(
    program: string,
    { path, card, restMs }: { path: string; card?: string; restMs: number },
  ) {
    this.#program = program;
    this.#args = card === undefined ? [path] : [path, card];
    this.#restMs = restMs;
  }

  /** What was said; of noise, nothing. */
  async ask(work: Work, signal?: AbortSignal): Promise<Heard> {
    signal?.throwIfAborted();
    const child = this.#start();
    const n = ++this.#asked;
    const stop = () => {
      if (child.connected) child.send({ stop: n } satisfies Ask);
      this.#waiting.get(n)?.failed(new Error("It was stopped."));
    };
    signal?.addEventListener("abort", stop, { once: true });
    // While someone waits for it, Core does not end.
    if ("samples" in work) child.channel?.ref();
    try {
      return await new Promise<Heard>((done, failed) => {
        this.#waiting.set(n, { done, failed });
        child.send({ n, ...work } satisfies Ask, (error) => {
          if (error !== null) failed(error);
        });
      });
    } finally {
      signal?.removeEventListener("abort", stop);
      this.#waiting.delete(n);
      if (this.#waiting.size === 0) {
        child.channel?.unref();
        this.#restSoon();
      }
    }
  }

  /** How many milliseconds it takes for so many seconds of noise. */
  async time(noise: number, signal?: AbortSignal): Promise<number> {
    const from = performance.now();
    await this.ask({ noise }, signal);
    return performance.now() - from;
  }

  /** Ends the process; what it was hearing fails. */
  close(): void {
    clearTimeout(this.#rest);
    this.#child?.kill();
    this.#ended(this.#child, "It was stopped.");
  }

  /** Ends it, unless it is hearing something: then it rests by itself later. */
  closeIdle(): void {
    if (this.#waiting.size === 0) this.close();
  }

  #start(): ChildProcess {
    clearTimeout(this.#rest);
    if (this.#child !== undefined) return this.#child;
    const child = started(this.#program, this.#args);
    child.on("message", (answer: Answer) => {
      if ("cards" in answer) return;
      const waiting = this.#waiting.get(answer.n);
      if ("text" in answer) waiting?.done(answer);
      else waiting?.failed(new Error(answer.problem));
    });
    child.on("error", (error) => this.#ended(child, error.message));
    child.on("exit", () => this.#ended(child, "It stopped by itself."));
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
