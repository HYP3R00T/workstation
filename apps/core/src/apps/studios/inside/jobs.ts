// A studio's long work, inside its process: each job is written down before it runs, so that one a crash or a restart cut
// off runs again with what it saved. Core is told how each stands, for Activity and the studio's screens.
import type { StudioJobInfo } from "@workstation/protocol";
import type { StudioJob } from "@workstation/studio-api";
import type { Logger } from "../../../base/logging/logger.ts";
import { messageOf } from "../../../base/shared/errors.ts";
import { inBackground } from "../../../base/shared/in-background.ts";
import { writePrivateFile } from "../../../base/storage/home.ts";
import { asList, readOrSetAside } from "../../../base/storage/json-file.ts";

/** Its file in the data folder: a name no studio can give one of `ctx.storage`. */
export const STUDIO_JOBS = ".jobs";
/** How often a job that keeps being cut off is run, before it counts as failed. */
const MOST_TRIES = 3;
const KEEP_ENDED = 20;
/** How long the screens wait to hear of progress again. */
const TELL_MS = 250;
/** What a job says of itself while it waits for memory, and how soon it asks again. */
const WAITS = "Waiting for memory";
const ASK_AGAIN_MS = 2_000;
/** How long jobs get to stop when the studio does. */
const END_MS = 4_000;

type Kept = StudioJobInfo & {
  args: unknown;
  /** What it saved to go on from. */
  saved?: unknown;
  tries: number;
};

type Running = { stop: AbortController; done: Promise<void> };

const over = ({ state }: StudioJobInfo): boolean =>
  state !== "waiting" && state !== "running";

export class Jobs {
  readonly #file: string;
  readonly #tell: (jobs: StudioJobInfo[], ended?: StudioJobInfo) => void;
  readonly #log: Pick<Logger, "warn">;
  readonly #kinds = new Map<string, StudioJob<unknown, unknown>>();
  readonly #running = new Map<number, Running>();
  #kept: Kept[] = [];
  #saving: Promise<void> = Promise.resolve();
  #telling: NodeJS.Timeout | undefined;
  readonly #admits: (since: number) => Promise<boolean>;
  /** Those that ask whether there is memory to start, and those told yes. */
  readonly #asking = new Set<number>();
  readonly #let = new Set<number>();
  /** Before `activate` has run, and once the studio stops, nothing starts. */
  #open = false;

  constructor(
    file: string,
    tell: (jobs: StudioJobInfo[], ended?: StudioJobInfo) => void,
    log: Pick<Logger, "warn">,
    /** Whether one that has waited since then may start now. */
    admits: (since: number) => Promise<boolean> = async () => true,
  ) {
    this.#file = file;
    this.#admits = admits;
    this.#tell = tell;
    this.#log = log;
    this.#kept = readOrSetAside(file, asList<Kept>, log) ?? [];
  }

  register(job: StudioJob<unknown, unknown>): void {
    this.#kinds.set(job.name, job);
  }

  list(): StudioJobInfo[] {
    return this.#kept.map(
      ({ args: _args, saved: _saved, tries: _tries, ...info }) => info,
    );
  }

  /** Everything is registered: goes on with what a stop or a crash cut off. */
  begin(): void {
    this.#open = true;
    for (const job of this.#kept)
      if (job.state === "running") job.state = "waiting";
    this.#next();
    if (this.#kept.length > 0) this.#say();
  }

  async start(name: string, args: unknown, label?: string): Promise<number> {
    const kind = this.#kinds.get(name);
    if (kind === undefined) throw new Error(`There is no job ${name}.`);
    const id = Math.max(0, ...this.#kept.map((job) => job.id)) + 1;
    this.#kept.push({
      id,
      name,
      label: label ?? kind.label ?? name,
      state: "waiting",
      at: Date.now(),
      args: args === undefined ? {} : JSON.parse(JSON.stringify(args)),
      tries: 0,
    });
    await this.#save();
    this.#next();
    this.#say();
    return id;
  }

  /** The person or an agent stops one: it does not run again. */
  async stop(id: number): Promise<boolean> {
    const job = this.#kept.find((item) => item.id === id && !over(item));
    if (job === undefined) return false;
    const running = this.#running.get(id);
    this.#end(job, "stopped");
    running?.stop.abort(new Error("It was stopped."));
    await this.#save();
    return true;
  }

  /** The studio stops: what runs is told to, and goes on when the studio runs again. */
  async close(): Promise<void> {
    this.#open = false;
    const running = [...this.#running.values()];
    for (const { stop } of running) stop.abort(new Error("The studio stops."));
    await Promise.race([
      Promise.all(running.map(({ done }) => done)),
      new Promise((resolve) => setTimeout(resolve, END_MS)),
    ]);
    // Being stopped is no fault of theirs.
    for (const job of this.#kept)
      if (job.state === "running") {
        job.state = "waiting";
        job.tries -= 1;
      }
    await this.#save();
  }

  #next(): void {
    if (!this.#open) return;
    for (const job of this.#kept) {
      if (job.state !== "waiting") continue;
      const kind = this.#kinds.get(job.name);
      if (kind === undefined)
        this.#end(job, "failed", "The studio no longer has this job.");
      else if (job.tries >= MOST_TRIES)
        this.#end(job, "failed", `It was cut off ${job.tries} times.`);
      else {
        const same = this.#kept.filter(
          ({ name, state }) => name === job.name && state === "running",
        );
        if (same.length >= (kind.atOnce ?? 1)) continue;
        if (this.#let.delete(job.id)) this.#run(job, kind);
        else
          inBackground(this.#ask(job), this.#log, `start the job ${job.name}`);
      }
    }
  }

  /** Asks Core whether there is memory for it, until there is. */
  async #ask(job: Kept): Promise<void> {
    if (this.#asking.has(job.id)) return;
    const since = Date.now();
    this.#asking.add(job.id);
    try {
      while (this.#open && job.state === "waiting") {
        if (await this.#admits(since)) {
          this.#let.add(job.id);
          return;
        }
        if (job.text !== WAITS) {
          job.text = WAITS;
          this.#say();
        }
        await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_MS));
      }
    } catch {
      // Core is gone, and this process ends with it.
    } finally {
      this.#asking.delete(job.id);
      if (this.#let.has(job.id)) this.#next();
    }
  }

  #run(job: Kept, kind: StudioJob<unknown, unknown>): void {
    const stop = new AbortController();
    job.state = "running";
    job.tries += 1;
    job.startedAt ??= Date.now();
    delete job.progress;
    if (job.text === WAITS) delete job.text;
    const work = async () => {
      // Written first: a job that ends the process must not be tried for ever.
      await this.#save();
      stop.signal.throwIfAborted();
      return kind.run(job.args, {
        id: job.id,
        signal: stop.signal,
        saved: job.saved as never,
        save: (value) => {
          const now = JSON.stringify(value);
          // It got further, so being cut off counts anew.
          if (now !== JSON.stringify(job.saved)) job.tries = 1;
          job.saved = JSON.parse(now);
          return this.#save();
        },
        progress: (share, text) => {
          if (job.state !== "running") return;
          if (share === undefined) delete job.progress;
          else job.progress = Math.min(1, Math.max(0, share));
          if (text !== undefined) job.text = text.slice(0, 200);
          this.#say();
        },
      });
    };
    const done = work().then(
      (said) => {
        // One that returns because it was told to stop has not finished.
        if (job.state === "running" && !stop.signal.aborted)
          this.#end(job, "done", typeof said === "string" ? said : undefined);
      },
      (error: unknown) => {
        // Cut off by the studio's own stop: it stays, to go on later.
        if (job.state === "running" && !stop.signal.aborted)
          this.#end(job, "failed", messageOf(error));
      },
    );
    this.#running.set(job.id, {
      stop,
      done: done.finally(() => {
        this.#running.delete(job.id);
        this.#next();
      }),
    });
  }

  #end(job: Kept, state: "done" | "failed" | "stopped", text?: string): void {
    job.state = state;
    job.endedAt = Date.now();
    delete job.progress;
    delete job.saved;
    if (text === undefined) delete job.text;
    else job.text = text.slice(0, 500);
    const ended = this.#kept.filter(over).slice(0, -KEEP_ENDED);
    this.#kept = this.#kept.filter((item) => !ended.includes(item));
    inBackground(this.#save(), this.#log, "save the jobs");
    clearTimeout(this.#telling);
    this.#telling = undefined;
    const { args: _args, saved: _saved, tries: _tries, ...info } = job;
    this.#tell(this.list(), info);
  }

  #say(): void {
    this.#telling ??= setTimeout(() => {
      this.#telling = undefined;
      this.#tell(this.list());
    }, TELL_MS);
  }

  #save(): Promise<void> {
    this.#saving = this.#saving
      .catch(() => {})
      .then(() => writePrivateFile(this.#file, JSON.stringify(this.#kept)));
    return this.#saving;
  }
}
