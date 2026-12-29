// How Core shuts down, after a start that failed as after a whole life: each part says how it ends when it opens, and
// they end the other way round. One that fails is logged and the rest still end, so the locks are always let go.
import { type Logger, silentLogger } from "../base/logging/logger.ts";

type Entry = { what: string; end: () => unknown };

export class Closing {
  /** Where failures go, once there is a log. */
  log: Logger = silentLogger;
  readonly #entries: Entry[] = [];
  #ended: Promise<unknown[]> | undefined;

  /**
   * `what` completes "could not …". Calling what this returns has it end before all that opened up to then, for a part
   * that others opened later need less than it needs them.
   */
  add(what: string, end: () => unknown): () => void {
    const entry = { what, end };
    this.#entries.push(entry);
    return () => {
      this.#entries.splice(this.#entries.indexOf(entry), 1);
      this.#entries.push(entry);
    };
  }

  /** Ends everything, once, and gives what went wrong. */
  end(): Promise<unknown[]> {
    this.#ended ??= this.#endAll();
    return this.#ended;
  }

  async #endAll(): Promise<unknown[]> {
    const failures: unknown[] = [];
    for (const { what, end } of this.#entries.reverse())
      try {
        await end();
      } catch (error) {
        failures.push(error);
        this.log.error(`could not ${what}`, { error });
      }
    return failures;
  }
}
