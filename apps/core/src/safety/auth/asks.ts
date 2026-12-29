// A browser that is not signed in asks to be, and the owner allows it in a window of theirs that is. Anything on this
// computer can ask, also a program of an agent's, so asking alone gives nothing: each request has a short code that Core
// makes, which the browser shows and the owner compares. What asked keeps a secret of its own, and only with that does it
// get its login code once the owner said yes.
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { SignInAsk } from "@workstation/protocol";

export const ASK_TTL_MS = 5 * 60 * 1000;
/** So many wait at a time from here, and as many from the home network, so that nobody can fill the owner's window. */
const MOST = 3;

const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

export class SignInAsks {
  /** By the hash of the secret. */
  readonly #asks = new Map<string, SignInAsk & { allowed?: true }>();
  readonly #now: () => number;
  readonly #changed: () => void;

  constructor(now: () => number, changed: () => void) {
    this.#now = now;
    this.#changed = changed;
  }

  /** A new request, or undefined while too many wait. */
  ask(
    client: string,
    home = false,
  ): (SignInAsk & { secret: string }) | undefined {
    const others = this.list();
    if (others.filter((one) => (one.home ?? false) === home).length >= MOST)
      return undefined;
    let code: string;
    do code = String(randomInt(1_000_000)).padStart(6, "0");
    while (others.some((one) => one.code === code));
    const now = this.#now();
    const ask: SignInAsk = {
      id: randomBytes(8).toString("hex"),
      code,
      client: client.slice(0, 300),
      askedAt: now,
      expiresAt: now + ASK_TTL_MS,
      ...(home ? { home } : {}),
    };
    const secret = randomBytes(32).toString("base64url");
    this.#asks.set(hash(secret), ask);
    // The windows that show it take it away.
    setTimeout(this.#changed, ASK_TTL_MS + 100).unref();
    this.#changed();
    return { ...ask, secret };
  }

  /** What waits for the owner, oldest first. */
  list(): SignInAsk[] {
    const now = this.#now();
    for (const [key, { expiresAt }] of this.#asks)
      if (expiresAt <= now) this.#asks.delete(key);
    return [...this.#asks.values()].filter((one) => !one.allowed);
  }

  /** The owner's yes or no; the request it was for, or undefined when that is gone. */
  settle(id: string, yes: boolean): SignInAsk | undefined {
    const ask = this.list().find((one) => one.id === id);
    if (ask === undefined) return undefined;
    for (const [key, one] of this.#asks)
      if (one.id === id) {
        if (yes) one.allowed = true;
        else this.#asks.delete(key);
      }
    this.#changed();
    return ask;
  }

  /** How the request with this secret stands. An allowed one is given once. */
  claim(secret: string): "waiting" | "allowed" | "ended" {
    this.list();
    const key = hash(secret);
    const ask = this.#asks.get(key);
    if (ask === undefined) return "ended";
    if (!ask.allowed) return "waiting";
    this.#asks.delete(key);
    return "allowed";
  }
}
