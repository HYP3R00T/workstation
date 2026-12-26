// When a studio's process may end because nothing needs it, and what is due while it does not run. It starts again for
// whatever comes: a screen, a tool, another studio, a change of its settings, or its own `ctx.every`.
import type { StudioRhythm } from "./wire.ts";

/** How long a studio runs on after it was last needed. */
export type RestTimes = {
  /** Nobody used it since it started. */
  unused: number;
  used: number;
  /** After a change the person can take back: that is lost with the process. */
  undo: number;
  /** The shortest pause between what it does now and then, and how soon after its start that is due the first time. */
  every: number;
};
const TIMES: RestTimes = {
  unused: 60_000,
  used: 10 * 60_000,
  undo: 60 * 60_000,
  every: 60_000,
};

/** The times with the owner's own for one that was used, read each time so that a change counts at once. 0: never. */
export const restingAfter = (minutes: () => number): RestTimes => ({
  ...TIMES,
  get used() {
    return minutes() * 60_000 || Number.POSITIVE_INFINITY;
  },
});

/**
 * How soon one rests while memory is short: after it was used, and after a screen of it last said that it shows, which a
 * screen does every five minutes.
 */
const SHORT = { used: 60_000, shown: 6 * 60_000 };

/** How often it is looked whether it is time: the owner may have changed how long that is. */
const LOOK_MS = 60_000;
/** The longest a timer can be set for. */
const FAR_MS = 2 ** 31 - 1;

export class Rest {
  readonly #times: RestTimes;
  readonly #sleep: () => void;
  #timer: NodeJS.Timeout | undefined;
  #calls = 0;
  #since = 0;
  #used = false;
  #shown = 0;

  /** `sleep` is called when it may be time; it calls `later` when it is not. */
  constructor(sleep: () => void, times: RestTimes = TIMES) {
    this.#sleep = sleep;
    this.#times = times;
  }

  /** Its process runs from now on. */
  begin(): void {
    this.#since = Date.now();
    this.#used = false;
    this.#wait();
  }

  /** Something needs it. */
  need(): void {
    this.#since = Date.now();
    this.#used = true;
  }

  /** A screen of it shows. */
  show(): void {
    this.#shown = Date.now();
  }

  /** Something it does by itself, which is no use of it. */
  async during<T>(work: () => Promise<T>): Promise<T> {
    this.#calls += 1;
    try {
      return await work();
    } finally {
      this.#calls -= 1;
    }
  }

  /** Whether it has been long enough, given the last change that can be undone; sooner while memory is `short`. */
  due(changedAt = 0, short = false): boolean {
    const now = Date.now();
    return (
      this.#calls === 0 &&
      (now - this.#since >= this.#for() ||
        (short &&
          this.#times.used !== Number.POSITIVE_INFINITY &&
          now - this.#since >= SHORT.used &&
          now - this.#shown >= SHORT.shown)) &&
      now - changedAt >= this.#times.undo
    );
  }

  later(): void {
    this.#wait();
  }

  end(): void {
    clearTimeout(this.#timer);
  }

  /** How long it runs on. One that never rests does not do so after a start nobody asked for either. */
  #for(): number {
    const { unused, used } = this.#times;
    return this.#used || used === Number.POSITIVE_INFINITY
      ? Math.max(unused, used)
      : unused;
  }

  #wait(): void {
    clearTimeout(this.#timer);
    const left = this.#since + this.#for() - Date.now();
    this.#timer = setTimeout(
      () => (this.due() ? this.#sleep() : this.#wait()),
      Math.min(Math.max(left, this.#times.unused / 2), LOOK_MS),
    );
    this.#timer.unref();
  }
}

/** What a studio does now and then, by its own `ctx.every`. */
export class Rhythms {
  readonly #due: (name: string) => Promise<void>;
  readonly #shortest: number;
  readonly #kept = new Map<
    string,
    { every: number; at: number; busy: boolean }
  >();
  #timer: NodeJS.Timeout | undefined;

  constructor(
    due: (name: string) => Promise<void>,
    { every }: RestTimes = TIMES,
  ) {
    this.#due = due;
    this.#shortest = every;
  }

  /** The ones it has now. One that stays keeps its next time. */
  set(rhythms: readonly StudioRhythm[]): void {
    for (const name of this.#kept.keys())
      if (!rhythms.some((one) => one.name === name)) this.#kept.delete(name);
    for (const { name, every: asked } of rhythms) {
      const every = Math.max(asked, this.#shortest);
      const kept = this.#kept.get(name);
      if (kept?.every === every) continue;
      this.#kept.set(name, {
        every,
        at: Date.now() + this.#shortest,
        busy: false,
      });
    }
    this.#wait();
  }

  #wait(): void {
    clearTimeout(this.#timer);
    if (this.#kept.size === 0) return;
    const next = Math.min(...[...this.#kept.values()].map(({ at }) => at));
    this.#timer = setTimeout(
      () => this.#run(),
      Math.min(Math.max(0, next - Date.now()), FAR_MS),
    );
    this.#timer.unref();
  }

  #run(): void {
    const now = Date.now();
    for (const [name, one] of this.#kept) {
      if (one.at > now) continue;
      one.at = now + one.every;
      // One that still runs is not started a second time.
      if (one.busy) continue;
      one.busy = true;
      void this.#due(name).finally(() => {
        one.busy = false;
      });
    }
    this.#wait();
  }
}
