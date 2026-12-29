// How the children agents start share this machine: only so many answer at once, and one that reaches its limit of time or
// tokens is stopped. A child waits here before its message is sent, so a queued one is just a conversation with nothing
// running. Who runs is read from the task graph, so nothing has to be given back when a child ends.
import { inBackground } from "../../base/shared/in-background.ts";
import type { ConversationId } from "../../models/engine/durable.ts";
import { room } from "../../safety/fence/room.ts";
import { context, HostPart } from "../host/part.ts";

/** How often the running children are held against their limits. */
const LOOK_MS = 2000;
/** A child let through counts as running for this long before the task graph has to show it. */
const STARTING_MS = 5000;

type Waiting = {
  child: number;
  start: () => void;
  /** Since when only memory is missing for it to start. */
  forMemory?: number;
};

export class WorkerRuns extends HostPart {
  #waiting: Waiting[] = [];
  readonly #starting = new Map<number, number>();
  /** The limit each child was stopped at, until its next run. */
  readonly #stoppedAt = new Map<number, string>();
  #timer: NodeJS.Timeout | undefined;

  /** Whether a child waits for others to end before it starts. */
  queued(id: number): boolean {
    return this.#waiting.some((item) => item.child === id);
  }

  /** Whether what it waits for is memory, not its turn. */
  waitsForMemory(id: number): boolean {
    return this.#waiting.some(
      (item) => item.child === id && item.forMemory !== undefined,
    );
  }

  limitOf(id: number): string | undefined {
    return this.#stoppedAt.get(id);
  }

  async turn(child: number, signal: AbortSignal | undefined): Promise<void> {
    // More for one that already runs, or has its place, joins that run.
    if (!this.host.runs.busy.has(child) && !this.#starting.has(child))
      await new Promise<void>((resolve, reject) => {
        const waiting: Waiting = {
          child,
          start: () => {
            signal?.removeEventListener("abort", stop);
            this.#starting.set(child, Date.now());
            resolve();
          },
        };
        const stop = () => {
          this.#waiting = this.#waiting.filter((item) => item !== waiting);
          this.store.publish();
          reject(signal?.reason);
        };
        if (signal?.aborted === true) return reject(signal.reason);
        signal?.addEventListener("abort", stop, { once: true });
        this.#waiting.push(waiting);
        this.changed();
        if (this.queued(child)) this.store.publish();
      });
    this.#stoppedAt.delete(child);
  }

  /** Ends the work of a child that has not started yet, with the task that owns it. False when it is not queued. */
  async stopQueued(id: number): Promise<boolean> {
    if (!this.queued(id)) return false;
    const record = await this.env.harness.commit(
      (tx) => tx.conversation(id as ConversationId),
      context,
    );
    if (record?.owner === undefined) return false;
    await this.env.harness.abortTask(record.owner.taskId, context);
    return true;
  }

  /** The children running now, and those just let through. */
  #running(): Set<number> {
    const { runs, hooks } = this.host;
    for (const [child, at] of this.#starting)
      if (runs.busy.has(child) || Date.now() - at > STARTING_MS)
        this.#starting.delete(child);
    return new Set([
      // One that waits at a spending limit does nothing now.
      ...[...runs.busy].filter(
        (id) => hooks.isHelper(id) && !this.host.spending.waiting(id),
      ),
      ...this.#starting.keys(),
    ]);
  }

  /** Starts the next ones there is room for. Called whenever what runs has changed. */
  changed(): void {
    const { atOnce, minutes, tokens } = this.env.workerLimits();
    const running = this.#running();
    for (const next of [...this.#waiting]) {
      if (atOnce !== 0 && running.size >= atOnce) break;
      // One whose project is full holds up no other project's.
      if (
        !room.admits(
          next.forMemory ?? Date.now(),
          this.store.projectIdOf(next.child),
        )
      ) {
        if (next.forMemory === undefined) {
          next.forMemory = Date.now();
          this.store.publish();
        }
        continue;
      }
      this.#waiting = this.#waiting.filter((item) => item !== next);
      running.add(next.child);
      next.start();
    }
    const look =
      this.#waiting.length > 0 ||
      (running.size > 0 && (minutes > 0 || tokens > 0));
    if (look) {
      this.#timer ??= setInterval(
        () =>
          inBackground(
            this.#look(),
            this.env.log,
            "hold running helpers to their limits",
          ),
        LOOK_MS,
      ).unref();
    } else {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  /** Stops the children past a limit, and tries the queue again, as the owner may have changed how many run. */
  async #look(): Promise<void> {
    const { minutes, tokens } = this.env.workerLimits();
    const { runs, hooks } = this.host;
    for (const id of runs.busy) {
      const { spending } = this.host;
      if (
        !hooks.isHelper(id) ||
        this.#stoppedAt.has(id) ||
        spending.waiting(id)
      )
        continue;
      const since = Math.max(
        runs.activity.get(id)?.since ?? Date.now(),
        spending.wentOn.get(id) ?? 0,
      );
      const over =
        minutes > 0 && Date.now() - since >= minutes * 60_000
          ? `It was stopped at the limit of ${minutes} minutes per task.`
          : tokens > 0 && (await this.host.answerLog.spentNow(id)) >= tokens
            ? `It was stopped at the limit of ${tokens.toLocaleString("en")} tokens per task.`
            : undefined;
      if (over === undefined || !runs.busy.has(id)) continue;
      this.#stoppedAt.set(id, over);
      this.env.log.info(`conversation ${id}: ${over}`);
      try {
        const child = await this.env.harness.conversation(
          id as ConversationId,
          context,
        );
        await child?.abort(context);
      } catch (error) {
        this.env.log.warn(`could not stop conversation ${id}`, { error });
      }
    }
    this.changed();
  }
}
