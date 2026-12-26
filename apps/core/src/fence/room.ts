// Whether there is room for more work. Agents and studios together get so much memory (hold.ts). From three quarters of it
// new background work waits here, and what nobody uses is closed, so that the limit itself is rarely met. What a person
// asks for never waits, nor does what already runs. See docs/designs/limits.md.
import { totalmem } from "node:os";
import type { Logger } from "../logging/logger.ts";
import {
  closeHold,
  endedByLinux,
  holdTo,
  openHold,
  usedByWork,
} from "./hold.ts";

/** Of the limit: where waiting begins, and where it ends again. */
const SHORT = 0.75;
const EASY = 0.65;
/** Above this, one thing starts at a time, so that what it takes shows before the next. */
const CLOSE = 0.5;
const APART_MS = 3_000;
const LOOK_MS = 5_000;
/** After this long one thing starts all the same: what fills the memory may itself wait for it. */
const MOST_WAIT_MS = 10 * 60_000;
const FORCED_APART_MS = 60_000;
/** Of the computer's memory, however much is allowed. */
const MOST_SHARE = 0.75;

/** How soon to ask again after a no. */
export const ASK_AGAIN_MS = 2_000;

const GB = 1024 ** 3;

type Options = {
  /** The machine folder of this Core. */
  root: string;
  /** Gigabytes, as the owner set it; 0 is no limit. */
  allowed: () => number;
  /** Megabytes for each studio; 0 is no limit. */
  perStudio: () => number;
  log: Logger;
};

export class Room {
  /** For tests: what is used now, in bytes. */
  measure: () => number | undefined = usedByWork;
  ended: () => number = endedByLinux;
  now: () => number = Date.now;
  #allowed: () => number = () => 0;
  #perStudio: () => number = () => 0;
  #log: Logger | undefined;
  #short = false;
  /** What Linux was last told; -1 for nothing yet. */
  #set: number | undefined = -1;
  #last = 0;
  /** Programs ended for want of memory that someone has been told of, and how many there were at the last look. */
  #told = 0;
  #seen = 0;
  #timer: NodeJS.Timeout | undefined;
  readonly #tidiers = new Set<() => void>();
  /** Told when a program was ended and nobody said so where it ran. */
  onEnded: (() => void) | undefined;

  async open({ root, allowed, perStudio, log }: Options): Promise<void> {
    this.#allowed = allowed;
    this.#perStudio = perStudio;
    this.#log = log;
    this.#short = false;
    this.#set = -1;
    this.#last = 0;
    const why = await openHold(root);
    if (why === undefined) log.info("agents and studios have a memory limit");
    else
      log.warn("Linux does not hold agents and studios to a memory limit", {
        why,
      });
    this.#told = this.#seen = this.ended();
    await this.set();
    clearInterval(this.#timer);
    this.#timer = setInterval(() => this.look(), LOOK_MS);
    this.#timer.unref();
  }

  /** The owner may have changed how much is allowed. */
  async set(): Promise<void> {
    const { most } = this;
    if (most === this.#set) return;
    this.#set = most;
    await holdTo(most).catch((error: unknown) =>
      this.#log?.warn("could not set the memory limit", { error }),
    );
  }

  async close(): Promise<void> {
    clearInterval(this.#timer);
    this.#tidiers.clear();
    this.onEnded = undefined;
    this.#allowed = this.#perStudio = () => 0;
    await closeHold();
  }

  /** What agents and studios may use together, in bytes; undefined is no limit. */
  get most(): number | undefined {
    const allowed = this.#allowed() * GB;
    return allowed > 0
      ? Math.floor(Math.min(allowed, totalmem() * MOST_SHARE))
      : undefined;
  }

  /** What one studio's Core part may use with all it starts, in bytes, from its next start. */
  get perStudio(): number | undefined {
    return this.#perStudio() * 1024 ** 2 || undefined;
  }

  /** How things stand, for the pop-up of the computer's load; undefined without a limit. */
  state(): { used: number; most: number; short: boolean } | undefined {
    const { most } = this;
    const used = this.measure();
    return most === undefined || used === undefined
      ? undefined
      : { used, most, short: this.#short };
  }

  /** Whether new work waits now. */
  get short(): boolean {
    return this.#short;
  }

  /** `tidy` closes what nobody uses, each time memory is short. */
  tidies(tidy: () => void): () => void {
    this.#tidiers.add(tidy);
    return () => this.#tidiers.delete(tidy);
  }

  look(): void {
    this.#weigh();
    // One look later, so that whoever ran it could say so first.
    if (this.#told < this.#seen) {
      this.#told = this.#seen;
      this.#log?.warn("Linux ended a program for want of memory");
      this.onEnded?.();
    }
    this.#seen = this.ended();
  }

  #weigh(): void {
    const used = this.measure();
    const { most } = this;
    const was = this.#short;
    this.#short =
      used !== undefined &&
      most !== undefined &&
      used >= most * (was ? EASY : SHORT);
    if (this.#short !== was)
      this.#log?.info(
        this.#short ? "new work waits for memory" : "there is room again",
        { used, most },
      );
    if (this.#short) for (const tidy of this.#tidiers) tidy();
  }

  /**
   * Whether work that has waited since `since` may start now. After a yes it must start; after a no, ask again in
   * ASK_AGAIN_MS.
   */
  admits(since: number): boolean {
    const now = this.now();
    this.#weigh();
    const { most } = this;
    const forced =
      now - since >= MOST_WAIT_MS && now - this.#last >= FORCED_APART_MS;
    if (this.#short && !forced) return false;
    if (
      !forced &&
      most !== undefined &&
      (this.measure() ?? 0) >= most * CLOSE &&
      now - this.#last < APART_MS
    )
      return false;
    this.#last = now;
    return true;
  }

  /** Whether a program that was just killed ended for want of memory. Each is told of once. */
  ranOut(): boolean {
    if (this.ended() <= this.#told) return false;
    this.#told += 1;
    return true;
  }

  /** The same in words, for a program that ended with this code, or with none by a signal. */
  whyEnded(code: number | null): string | undefined {
    return (code === null || code === 137) && this.ranOut()
      ? RAN_OUT
      : undefined;
  }
}

/** The one of this Core. */
export const room = new Room();

/** For whoever ran a program that Linux ended. */
export const RAN_OUT =
  "[Linux ended a program here, because agents and studios had used all the memory they may use together. What it was doing is not finished. Do it in smaller parts, or with fewer things side by side, before you try the same again.]";
