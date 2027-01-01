// The machine's load. One timer looks at the CPUs' counters and the memory every second, which takes a fifth of a
// millisecond, and keeps the last five minutes in memory. CPU is what the counters say was spent between two looks, not the load average, which lags by a
// minute and counts waiting processes.
import { cpus, freemem, totalmem } from "node:os";
import type { LoadSample } from "@workstation/protocol";

const EVERY = 1000;
const KEEP = 300;
/** What the status bar's line shows, and a few more for a page that asks late. */
const RECENT = 30;

/** Milliseconds all CPUs have spent, in total and doing nothing, since the machine started. */
export type CpuTimes = { total: number; idle: number };

export function cpuTimes(list = cpus()): CpuTimes {
  let total = 0;
  let idle = 0;
  for (const { times } of list) {
    total += times.user + times.nice + times.sys + times.idle + times.irq;
    idle += times.idle;
  }
  return { total, idle };
}

/** The share of the CPUs in use between two looks, in percent; undefined when no time passed between them. */
export function cpuBetween(
  before: CpuTimes,
  after: CpuTimes,
): number | undefined {
  const total = after.total - before.total;
  if (total <= 0) return undefined;
  const busy = total - (after.idle - before.idle);
  return Math.min(100, Math.max(0, Math.round((busy / total) * 100)));
}

export class LoadHistory {
  readonly #times: () => CpuTimes;
  readonly #memory: () => number;
  #last: CpuTimes;
  #samples: LoadSample[] = [];
  #timer: NodeJS.Timeout | undefined;

  constructor(
    times: () => CpuTimes = cpuTimes,
    memory: () => number = () => totalmem() - freemem(),
  ) {
    this.#times = times;
    this.#memory = memory;
    this.#last = times();
  }

  start(): void {
    this.#timer = setInterval(() => this.look(), EVERY);
    this.#timer.unref();
  }

  close(): void {
    clearInterval(this.#timer);
  }

  look(at = Date.now()): void {
    const times = this.#times();
    const cpu = cpuBetween(this.#last, times);
    if (cpu === undefined) return;
    this.#last = times;
    this.#samples = [
      ...this.#samples,
      { at, cpu, memory: this.#memory() },
    ].slice(-KEEP);
  }

  /** Percent of the CPUs in use at the last look; before the first one, since Core started. */
  cpu(): number {
    return (
      this.#samples.at(-1)?.cpu ?? cpuBetween(this.#last, this.#times()) ?? 0
    );
  }

  /** The last five minutes, oldest first. A gap, as after sleep, shows in the times. */
  history(now = Date.now()): LoadSample[] {
    return this.#samples.filter((item) => item.at > now - KEEP * EVERY);
  }

  /** The end of the history, short enough to go with every answer about the machine. */
  recent(now = Date.now()): LoadSample[] {
    return this.history(now).slice(-RECENT);
  }
}
