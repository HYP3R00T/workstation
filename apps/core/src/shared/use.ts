// Whether anyone still uses something that a browser looks at.
import type { ServerResponse } from "node:http";

/** A page that stays open is a use for this long: one is easily forgotten in a tab. */
const FORGOTTEN_MS = 12 * 60 * 60_000;

export class Use {
  #at = Date.now();
  #open = 0;

  /** Something was asked for; an answer that stays open is a page that listens. */
  asked(res: ServerResponse): void {
    this.#at = Date.now();
    this.#open += 1;
    res.once("close", () => {
      this.#open -= 1;
    });
  }

  unused(ms: number): boolean {
    const quiet = Date.now() - this.#at;
    return quiet > (this.#open > 0 ? Math.max(ms, FORGOTTEN_MS) : ms);
  }
}

/** How long what nobody uses stays. */
export const UNUSED_MS = 30 * 60_000;
