// How often something may be tried.

/** Allows `limit` events per `windowMs`, counted together for every caller: Core has one user, on one machine. */
export class RateLimit {
  readonly #times: number[] = [];
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #now: () => number;

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  /** Counts one attempt; false when over the limit. */
  take(): boolean {
    const now = this.#now();
    while (
      this.#times.length > 0 &&
      (this.#times[0] ?? 0) <= now - this.#windowMs
    )
      this.#times.shift();
    if (this.#times.length >= this.#limit) return false;
    this.#times.push(now);
    return true;
  }
}

/** So many addresses are remembered: more than a home has, and no more than Core's memory bears. */
const MOST = 256;

/** The same for each address on the home network by itself, so that a neighbour who tries all the time locks out only themselves. */
export class RateLimits {
  readonly #limits = new Map<string, RateLimit>();
  readonly #make: () => RateLimit;

  constructor(make: () => RateLimit) {
    this.#make = make;
  }

  take(address: string): boolean {
    const limit = this.#limits.get(address) ?? this.#make();
    // The one that was quiet longest is the first to go.
    this.#limits.delete(address);
    this.#limits.set(address, limit);
    const [oldest] = this.#limits.keys();
    if (this.#limits.size > MOST && oldest !== undefined)
      this.#limits.delete(oldest);
    return limit.take();
  }
}
