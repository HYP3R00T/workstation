// Whether the speech model runs on a graphics card. Each card first has to translate its programs, which takes up to half a
// minute once, and a small one can be slower than the processor. So the processor hears until a card has shown that it is
// quicker, and again whenever the card fails: a missing or broken driver is never the owner's trouble.
import type { SpeechCard } from "@workstation/protocol";
import type { Device } from "./speech-process.ts";
import { findCards, type Heard, SpeechWorker } from "./speech-worker.ts";

/** Seconds of sound to compare with. */
const TRIAL = 12;
/** Other lengths use other programs of the card. */
const LENGTHS = [3, 25, 60];
const TRIAL_MS = 120_000;
const LATE = new Error("It took too long.");
/** A card that fell this often is left alone until Core starts again. */
const FALLS = 3;

export class SpeechOnCard {
  readonly #program: string;
  readonly #processor: SpeechWorker;
  readonly #options: { path: string; restMs: number };
  #finding: Promise<void> | undefined;
  #trying: Promise<void> | undefined;
  /** Undefined until it was looked for, null where there is none. */
  #card: Device | null | undefined;
  #state: SpeechCard["state"] = "untried";
  #worker: SpeechWorker | undefined;
  #falls = 0;
  /** Why it fell last, until it works again. */
  #problem: string | undefined;

  constructor(
    program: string,
    processor: SpeechWorker,
    options: { path: string; restMs: number },
  ) {
    this.#program = program;
    this.#processor = processor;
    this.#options = options;
  }

  /** The card as far as it is known; asking starts the search. */
  state(): SpeechCard | null | undefined {
    void this.#find();
    return (
      this.#card && {
        ...{ name: this.#card.name, state: this.#state },
        ...(this.#problem === undefined ? {} : { problem: this.#problem }),
      }
    );
  }

  /** What was said, or undefined when the processor has to hear it. */
  async hear(
    samples: Uint8Array,
    signal: AbortSignal,
  ): Promise<Heard | undefined> {
    const worker = this.#worker;
    if (this.#state !== "used" || worker === undefined) return undefined;
    // A card that hangs is given up, long after it should have been done.
    const late = AbortSignal.timeout(
      10_000 + Math.ceil(samples.byteLength / 128),
    );
    try {
      return await worker.ask({ samples }, AbortSignal.any([signal, late]));
    } catch (error) {
      signal.throwIfAborted();
      this.#fell(late.aborted ? LATE : error);
      return undefined;
    }
  }

  /** Tries the card, once, while the processor goes on hearing. `again`: also one that was given up. */
  tryOut({ again = false } = {}): Promise<void> {
    if (again && this.#state === "failed") {
      this.#falls = 0;
      this.#state = "untried";
    }
    this.#trying ??= this.#tryOut().finally(() => {
      this.#trying = undefined;
    });
    return this.#trying;
  }

  async #tryOut(): Promise<void> {
    await this.#find();
    if (!this.#card || this.#state !== "untried") return;
    this.#state = "trying";
    const card = new SpeechWorker(this.#program, {
      ...this.#options,
      card: this.#card.id,
    });
    this.#worker = card;
    const signal = AbortSignal.timeout(TRIAL_MS);
    try {
      await card.time(TRIAL, signal);
      const onCard = await card.time(TRIAL, signal);
      if (onCard >= (await this.#processor.time(TRIAL, signal))) {
        this.#state = "slower";
        this.#problem = undefined;
        return card.close();
      }
      for (const length of LENGTHS) await card.time(length, signal);
      // Closed meanwhile, such as with the model taken away.
      if (this.#worker !== card) return card.close();
      this.#state = "used";
      this.#problem = undefined;
      this.#processor.closeIdle();
    } catch (error) {
      if (this.#worker === card) this.#fell(signal.aborted ? LATE : error);
      else card.close();
    }
  }

  /** Ends its process. A card that was being tried is tried again later. */
  close(): void {
    this.#worker?.close();
    if (this.#state !== "trying") return;
    this.#worker = undefined;
    this.#state = "untried";
  }

  #find(): Promise<void> {
    this.#finding ??= findCards(this.#program).then((cards) => {
      // One of its own goes before one that is part of the processor.
      this.#card = cards.find(({ own }) => own) ?? cards[0] ?? null;
    });
    return this.#finding;
  }

  #fell(why: unknown): void {
    this.#problem = why instanceof Error ? why.message : `${why}`;
    this.#worker?.close();
    this.#worker = undefined;
    this.#state = ++this.#falls < FALLS ? "untried" : "failed";
  }
}
