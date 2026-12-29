// Whether there is room for more work. While the owner has limits on, agents and studios together get so much memory and
// processor (hold.ts), and a project or studio may have less of its own, never more. From three quarters of the memory
// new background work waits here, and what nobody uses is closed, so that the limit itself is rarely met. What a person
// asks for never waits, nor does what already runs. With limits off it only counts. See docs/develop/limits.md.
import { cpus, totalmem } from "node:os";
import { setTimeout } from "node:timers/promises";
import {
  APP_GB,
  type LimitsInfo,
  memorySteps,
  type OwnLimit,
  STUDIO_THREADS,
  threadSteps,
  usualMemory,
  usualThreads,
} from "@workstation/protocol";
import { type Logger, silentLogger } from "../../base/logging/logger.ts";
import { given } from "../../base/shared/given.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import {
  closeHold,
  endedByLinux,
  findsProject,
  type Group,
  holdTo,
  isHeld,
  openHold,
  type Share,
  usedBy,
  type Whose,
} from "./hold.ts";
import type { Kind, Shares } from "./shares.ts";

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

/** How soon to ask again after a no. */
export const ASK_AGAIN_MS = 2_000;

const MB = 1024 ** 2;

/** What the owner set for the whole computer. */
export type Limits = {
  on: boolean;
  /** Gigabytes, with the app's own, and threads; 0 is the usual for this computer. */
  memory: number;
  threads: number;
  /** Megabytes for a studio that has no limit of its own. */
  studio: number;
};

/** In megabytes and threads. */
type Change = {
  memory?: number | null | undefined;
  threads?: number | null | undefined;
};

type Options = {
  /** The machine folder of this Core. */
  root: string;
  limits: () => Limits;
  shares: Shares;
  log: Logger;
};

export class Room {
  /** For tests: what a group uses now, in bytes. */
  measure: (group: Group) => number | undefined = usedBy;
  ended: () => number = endedByLinux;
  now: () => number = Date.now;
  #limits: () => Limits = () => ({
    on: false,
    memory: 0,
    threads: 0,
    studio: 0,
  });
  #shares: Shares | undefined;
  #log: Logger | undefined;
  #short = false;
  #last = 0;
  /** What Linux was last told of each group, and the ones that used more than their limit when it was set. */
  readonly #told = new Map<Group, string>();
  readonly #over = new Map<Group, { limit: number; now: number }>();
  #setting: Promise<void> = Promise.resolve();
  /** Programs ended for want of memory that someone has been told of, and how many there were at the last look. */
  #known = 0;
  #seen = 0;
  #timer: NodeJS.Timeout | undefined;
  readonly #tidiers = new Set<() => void>();
  /** Told when a program was ended and nobody said so where it ran. */
  onEnded: (() => void) | undefined;

  async open({ root, limits, shares, log }: Options): Promise<void> {
    this.#limits = limits;
    this.#shares = shares;
    this.#log = log;
    this.#short = false;
    this.#last = 0;
    this.#told.clear();
    this.#over.clear();
    const why = await openHold(root);
    if (why !== undefined)
      log.warn("Linux cannot hold agents and studios to a limit here", { why });
    this.#known = this.#seen = this.ended();
    await this.set();
    clearInterval(this.#timer);
    this.#timer = setInterval(() => this.look(), LOOK_MS);
    this.#timer.unref();
  }

  /** How the project of a program is found, once there are any. */
  finds(find: (whose: Whose) => string | undefined): void {
    findsProject(find);
  }

  /** Tells Linux what counts now. Called when the owner or an agent changed it; what is as it was costs nothing. */
  set(): Promise<void> {
    // One that failed does not keep the next from being set.
    this.#setting = this.#setting
      .catch(() => {})
      .then(async () => {
        const projects = this.#shares?.all("project") ?? [];
        const wanted = new Map<Group, Share>([
          ["all", this.on ? this.whole : {}],
          ...projects.map(([id]): [Group, Share] => [
            `project:${id}`,
            this.ofProject(id),
          ]),
        ]);
        // Those that had one before, and studios that run.
        for (const group of this.#told.keys())
          if (!wanted.has(group))
            wanted.set(
              group,
              group.startsWith("studio:")
                ? this.ofStudio(group.slice("studio:".length))
                : {},
            );
        for (const [group, share] of wanted) await this.#tell(group, share);
      });
    return this.#setting;
  }

  /**
   * A limit under what is in use would end a program at once, though nothing ran wild. So such a group first gets a little
   * more than it uses, which goes down with its use (`look`): it can only shrink.
   */
  async #tell(group: Group, share: Share): Promise<void> {
    const { memory } = share;
    const used = this.measure(group) ?? 0;
    let most = memory;
    if (
      memory !== undefined &&
      used * 1.1 > memory &&
      this.#fresh(group, memory)
    ) {
      const before = this.#over.get(group);
      most = Math.min(
        before?.limit === memory ? before.now : Number.POSITIVE_INFINITY,
        Math.max(memory, Math.ceil(used * 1.1)),
      );
      if (most > memory) this.#over.set(group, { limit: memory, now: most });
      else this.#over.delete(group);
    } else this.#over.delete(group);
    const said = JSON.stringify([most, share.threads]);
    if ((this.#told.get(group) ?? "[null,null]") === said) return;
    this.#told.set(group, said);
    await holdTo(group, { memory: most, threads: share.threads }).catch(
      (error: unknown) =>
        // A studio's process may just have ended.
        this.#log?.info("could not set a limit", { group, error }),
    );
  }

  /** Whether this limit is not the one that already holds, which nothing can be over. */
  #fresh(group: Group, memory: number): boolean {
    return (
      this.#over.has(group) ||
      JSON.parse(this.#told.get(group) ?? "[null]")[0] !== memory
    );
  }

  async close(): Promise<void> {
    clearInterval(this.#timer);
    this.#tidiers.clear();
    this.onEnded = undefined;
    this.#limits = () => ({ on: false, memory: 0, threads: 0, studio: 0 });
    this.#shares = undefined;
    await this.#setting;
    await closeHold();
  }

  get on(): boolean {
    return this.#limits().on;
  }

  /** What agents and studios may use together while limits are on: the owner's number without what the app takes. */
  get whole(): Required<{ [Key in keyof Share]: number }> {
    const { memory, threads } = this.#limits();
    const total = totalmem();
    const cores = cpus().length;
    return {
      memory:
        (Math.min(
          memory || usualMemory(total),
          memorySteps(total).at(-1) ?? 2,
        ) -
          APP_GB) *
        1024 *
        MB,
      threads: Math.min(
        threads || usualThreads(cores),
        threadSteps(cores).at(-1) ?? 2,
      ),
    };
  }

  /** What one project may use, never more than all together. Without one of its own, it shares in all. */
  ofProject(id: string): Share {
    const own = this.#shares?.of("project", id);
    if (!this.on || own === undefined) return {};
    const { memory, threads } = this.whole;
    return {
      memory:
        own.memory === undefined
          ? undefined
          : Math.min(own.memory * MB, memory),
      threads:
        own.threads === undefined ? undefined : Math.min(own.threads, threads),
    };
  }

  /** What a studio's Core part may use with all it starts. */
  ofStudio(id: string): Share {
    if (!this.on) return {};
    const own = this.#shares?.of("studio", id);
    const { memory, threads } = this.whole;
    return {
      memory: Math.min((own?.memory ?? this.#limits().studio) * MB, memory),
      threads: Math.min(own?.threads ?? STUDIO_THREADS, threads),
    };
  }

  /** The same for one that starts now: from here on, a change reaches it. */
  startsStudio(id: string): Share {
    const share = this.ofStudio(id);
    this.#told.set(
      `studio:${id}`,
      JSON.stringify([share.memory, share.threads]),
    );
    this.#over.delete(`studio:${id}`);
    return share;
  }

  /** Refuses more for one than all have together. */
  check(change: Change): void {
    const { memory, threads } = this.whole;
    if ((change.memory ?? 0) * MB > memory)
      throw new Error(
        `All agents and studios may use ${memory / MB} MB together, so one cannot have ${change.memory} MB.`,
      );
    if ((change.threads ?? 0) > threads)
      throw new Error(
        `All agents and studios may use ${threads} threads together, so one cannot have ${change.threads}.`,
      );
  }

  /** Changes a project's or studio's own limit; `null` goes back to the usual. */
  async change(
    kind: Kind,
    id: string,
    change: Change,
    by: "owner" | "agent",
  ): Promise<void> {
    if (this.#shares === undefined) throw new Error("Limits are not ready.");
    this.check(change);
    const before = this.#shares.of(kind, id);
    const next = (key: "memory" | "threads") =>
      change[key] === undefined ? before?.[key] : (change[key] ?? undefined);
    await this.#shares.set(kind, id, {
      ...given({ memory: next("memory"), threads: next("threads") }),
      by,
    });
    await this.set();
  }

  own(kind: Kind, id: string): OwnLimit | undefined {
    return this.#shares?.of(kind, id);
  }

  /** All of it for Preferences and Athena, with what each uses now. */
  info(projects: readonly string[], studios: readonly string[]): LimitsInfo {
    const { memory, threads } = this.whole;
    const each = (kind: Kind, ids: readonly string[]) =>
      Object.fromEntries(
        ids.map((id) => [
          id,
          {
            ...this.own(kind, id),
            ...given({ used: this.measure(`${kind}:${id}`) }),
          },
        ]),
      );
    return {
      on: this.on,
      held: isHeld(),
      total: totalmem(),
      cores: cpus().length,
      memory: memory / MB,
      threads,
      ...given({ used: this.measure("all") }),
      projects: each("project", projects),
      studioMemory: this.#limits().studio,
      studios: each("studio", studios),
    };
  }

  /** How things stand, for the pop-up of the computer's load. */
  state(): { used: number; most?: number; short: boolean } | undefined {
    const used = this.measure("all");
    return used === undefined
      ? undefined
      : {
          used,
          ...(this.on ? { most: this.whole.memory } : {}),
          short: this.#short,
        };
  }

  /** The limits are others now, or may be. */
  changed(): void {
    inBackground(
      this.set(),
      this.#log ?? silentLogger,
      "set the limits of agents and studios",
    );
  }

  /** `tidy` closes what nobody uses, each time memory is short. */
  tidies(tidy: () => void): () => void {
    this.#tidiers.add(tidy);
    return () => this.#tidiers.delete(tidy);
  }

  look(): void {
    this.#weigh();
    if (this.#over.size > 0) this.changed();
    // One look later, so that whoever ran it could say so first.
    if (this.#known < this.#seen) {
      this.#known = this.#seen;
      this.#log?.warn("Linux ended a program for want of memory");
      this.onEnded?.();
    }
    this.#seen = this.ended();
  }

  #weigh(): void {
    const was = this.#short;
    this.#short =
      this.on &&
      (this.measure("all") ?? 0) >= this.whole.memory * (was ? EASY : SHORT);
    if (this.#short !== was)
      this.#log?.info(
        this.#short ? "new work waits for memory" : "there is room again",
      );
    if (this.#short) for (const tidy of this.#tidiers) tidy();
  }

  /** Whether a project has used up three quarters of its own. */
  #full(project: string | undefined): boolean {
    if (project === undefined) return false;
    const { memory } = this.ofProject(project);
    return (
      memory !== undefined &&
      (this.measure(`project:${project}`) ?? 0) >= memory * SHORT
    );
  }

  /**
   * Whether work that has waited since `since` may start now, in `project` if it is in one. After a yes it must start;
   * after a no, ask again in ASK_AGAIN_MS.
   */
  admits(since: number, project?: string): boolean {
    if (!this.on) return true;
    const now = this.now();
    this.#weigh();
    const forced =
      now - since >= MOST_WAIT_MS && now - this.#last >= FORCED_APART_MS;
    if (!forced) {
      if (this.#short || this.#full(project)) return false;
      if (
        (this.measure("all") ?? 0) >= this.whole.memory * CLOSE &&
        now - this.#last < APART_MS
      )
        return false;
    }
    this.#last = now;
    return true;
  }

  /** Waits until work may start. `waits` is called once if it has to. */
  async enters(project: string | undefined, waits: () => void): Promise<void> {
    const since = this.now();
    for (let first = true; !this.admits(since, project); first = false) {
      if (first) waits();
      await setTimeout(ASK_AGAIN_MS, undefined, { ref: false });
    }
  }

  /** Whether a program that was just killed ended for want of memory. Each is told of once. */
  ranOut(): boolean {
    if (this.ended() <= this.#known) return false;
    this.#known += 1;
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
  "[Linux ended a program here for want of memory: it, its project, or all agents and studios together reached their limit. What it was doing is not finished. Do it in smaller parts, or with fewer things side by side, before you try the same again.]";
