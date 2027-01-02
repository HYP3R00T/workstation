// Which programs use the most CPU, memory and disk, read from Linux's /proc when someone asks. All processes of a program
// count as one, under the name of the program file. Command lines are never read: they can hold secrets.
import { access, readdir, readFile, readlink } from "node:fs/promises";
import { totalmem } from "node:os";
import { basename } from "node:path";
import type { MachineDetail, ProgramLoad } from "@workstation/protocol";
import { type CpuTimes, cpuTimes } from "./load.ts";

/** How many of each measure: enough for a list of them in any order. */
const MOST = 8;
const PAGE = 4096;
/** Counters older than this say what a program did a while ago, not now. */
const STALE = 15_000;
/** How long to watch when there is nothing recent to compare with. */
const WATCH = 400;

/** Names people know better than the program file's. */
const NAMES: Record<string, string> = {
  bun: "Bun",
  brave: "Brave",
  chrome: "Chrome",
  chromium: "Chromium",
  claude: "Claude Code",
  "claude-desktop": "Claude",
  code: "VS Code",
  electron: "Electron app",
  firefox: "Firefox",
  node: "Node.js",
  java: "Java",
  python: "Python",
  rustc: "Rust compiler",
};

/** What to call a program, from its file and the short name the system keeps for the process. */
export function programName(file: string | undefined, comm: string): string {
  const name = basename((file ?? "").replace(/ \(deleted\)$/, ""));
  // A file named after its version ("2.1.3") says nothing, and another user's file cannot be read.
  const known = name === "" || /^[\d.]+$/.test(name) ? comm : name;
  const plain = known.replace(/^(python)[\d.]+$/, "$1");
  return NAMES[plain] ?? plain;
}

/** The process name, its parent, its CPU ticks and when it started, from `/proc/<pid>/stat`. */
export function parseStat(
  text: string,
):
  | { comm: string; ticks: number; parent: number; started: string }
  | undefined {
  // The name is in brackets and may itself hold brackets and spaces.
  const open = text.indexOf("(");
  const close = text.lastIndexOf(")");
  if (open < 0 || close < open) return undefined;
  const rest = text.slice(close + 2).split(" ");
  return {
    comm: text.slice(open + 1, close),
    parent: Number(rest[1]),
    ticks: Number(rest[11]) + Number(rest[12]),
    started: rest[19] ?? "",
  };
}

/** What a process read from and wrote to disks since it started, from `/proc/<pid>/io`; not what came from memory. */
export function parseIo(text: string): number {
  const of = (name: string) =>
    Number(new RegExp(`^${name}: (\\d+)$`, "m").exec(text)?.[1] ?? 0);
  return of("read_bytes") + of("write_bytes") - of("cancelled_write_bytes");
}

/** Bytes read and written since the start, from `/proc/diskstats`, of these disks. Its sectors are always 512 bytes. */
export function parseDisks(
  text: string,
  disks: ReadonlySet<string>,
): { read: number; write: number } {
  const sum = { read: 0, write: 0 };
  for (const line of text.split("\n")) {
    const [, , name = "", , , read, , , , write] = line.trim().split(/\s+/);
    if (!disks.has(name)) continue;
    sum.read += Number(read) * 512;
    sum.write += Number(write) * 512;
  }
  return sum;
}

export type Process = {
  pid: number;
  name: string;
  ticks: number;
  /** The studio it belongs to, which `name` then is. */
  studio?: boolean;
  /** Bytes only this process holds: shared pages would be counted once for every process. */
  memory: number;
  /** Bytes it read and wrote on disks so far. Absent where it is not ours to read, as another user's is. */
  disk?: number;
};

export type Reading = {
  at: number;
  cpu: CpuTimes;
  processes: Process[];
  /** All disks together, so far. */
  disks?: { read: number; write: number } | undefined;
};

/** The programs that use the most of each, heaviest of all first, and everything else, between two readings. */
export function busiest(
  before: Reading,
  after: Reading,
  memoryUsed: number,
  memoryTotal: number,
): NonNullable<MachineDetail["programs"]> {
  const ticksBefore = new Map(
    before.processes.map((item) => [item.pid, item.ticks]),
  );
  const diskBefore = new Map(
    before.processes.map((item) => [item.pid, item.disk]),
  );
  const seconds = Math.max(0.001, (after.at - before.at) / 1000);
  // The kernel counts processes in ticks of 10 ms, and the CPUs' own counters are in milliseconds.
  const total = Math.max(1, after.cpu.total - before.cpu.total);
  const programs = new Map<string, ProgramLoad>();
  const studios = new Set<string>();
  for (const item of after.processes) {
    const spent = Math.max(
      0,
      item.ticks - (ticksBefore.get(item.pid) ?? item.ticks),
    );
    const sum = programs.get(item.name) ?? {
      name: item.name,
      cpu: 0,
      memory: 0,
    };
    if (item.studio === true) studios.add(item.name);
    sum.cpu += ((spent * 10) / total) * 100;
    sum.memory += item.memory;
    // A program is known by those of its processes that can be read, and unknown, not zero, where none can.
    if (item.disk !== undefined)
      sum.disk =
        (sum.disk ?? 0) +
        Math.max(0, item.disk - (diskBefore.get(item.pid) ?? item.disk)) /
          seconds;
    programs.set(item.name, sum);
  }
  // CPU and memory weigh the same: each is a share of what the machine has.
  const weight = (item: ProgramLoad) =>
    item.cpu + (item.memory / memoryTotal) * 100;
  const all = [...programs.values()].sort((a, b) => weight(b) - weight(a));
  const own = all.filter((item) => studios.has(item.name));
  const others = all.filter((item) => !studios.has(item.name));
  const most = new Set(
    [
      weight,
      (item: ProgramLoad) => item.cpu,
      (item: ProgramLoad) => item.memory,
      (item: ProgramLoad) => item.disk ?? -1,
    ].flatMap((of) => [...others].sort((a, b) => of(b) - of(a)).slice(0, MOST)),
  );
  const top = others.filter((item) => most.has(item));
  const busy = ((total - (after.cpu.idle - before.cpu.idle)) / total) * 100;
  const left = (whole: number, of: (item: ProgramLoad) => number) =>
    Math.max(
      0,
      whole - [...top, ...own].reduce((sum, item) => sum + of(item), 0),
    );
  const { disks } = after;
  return {
    top,
    studios: own,
    ...(disks === undefined || before.disks === undefined
      ? {}
      : {
          disk: {
            read: Math.max(0, disks.read - before.disks.read) / seconds,
            write: Math.max(0, disks.write - before.disks.write) / seconds,
          },
        }),
    rest: {
      name: "Everything else",
      cpu: left(busy, (item) => item.cpu),
      memory: left(memoryUsed, (item) => item.memory),
    },
  };
}

/** Puts what a studio started, however deep, under the studio's name. */
export function underStudios<T extends { pid: number; parent: number }>(
  processes: readonly T[],
  studios: ReadonlyMap<number, string>,
): (T & { name?: string; studio?: boolean })[] {
  const parents = new Map(processes.map((item) => [item.pid, item.parent]));
  return processes.map((item) => {
    let at: number | undefined = item.pid;
    for (let up = 0; at !== undefined && up < 50; up++) {
      const name = studios.get(at);
      if (name !== undefined) return { ...item, name, studio: true };
      at = parents.get(at);
    }
    return item;
  });
}

/** What does not change about a process while it runs the same program, so that it is asked once. */
type Known = { key: string; file: string | undefined; closed: boolean };

/** The disks themselves: partitions, and what is laid over them such as encryption, would count the same bytes again. */
async function wholeDisks(): Promise<ReadonlySet<string>> {
  const names = await readdir("/sys/block").catch(() => []);
  const own = await Promise.all(
    names.map((name) =>
      access(`/sys/block/${name}/device`).then(
        () => [name],
        () => [],
      ),
    ),
  );
  return new Set(own.flat());
}

/** `known` is what the last reading found, and is brought up to date. */
async function readProcesses(
  studios: ReadonlyMap<number, string>,
  known: Map<number, Known>,
): Promise<Reading | undefined> {
  const entries = await readdir("/proc").catch(() => []);
  const cpu = cpuTimes();
  const at = Date.now();
  const disks = Promise.all([
    readFile("/proc/diskstats", "utf8"),
    wholeDisks(),
  ]).then(
    ([text, whole]) => parseDisks(text, whole),
    () => undefined,
  );
  const processes = await Promise.all(
    entries
      .filter((entry) => /^\d+$/.test(entry))
      .map(
        async (entry): Promise<(Process & { parent: number }) | undefined> => {
          try {
            const pid = Number(entry);
            const last = known.get(pid);
            // Another user's process says no each time, and asking costs as much as an answer.
            const [stat, statm, io] = await Promise.all([
              readFile(`/proc/${entry}/stat`, "utf8"),
              readFile(`/proc/${entry}/statm`, "utf8"),
              last?.closed === true
                ? undefined
                : readFile(`/proc/${entry}/io`, "utf8").catch(() => undefined),
            ]);
            const parsed = parseStat(stat);
            if (parsed === undefined) return undefined;
            const [, resident = 0, shared = 0] = statm.split(" ").map(Number);
            const key = `${parsed.started} ${parsed.comm}`;
            const same = last?.key === key;
            const file = same
              ? last.file
              : await readlink(`/proc/${entry}/exe`).catch(() => undefined);
            // A number that another process had before is asked again next time.
            known.set(pid, {
              key,
              file,
              closed: last?.closed === true ? same : io === undefined,
            });
            return {
              pid,
              parent: parsed.parent,
              name:
                pid === process.pid
                  ? "Workstation"
                  : pid === 2 || parsed.parent === 2
                    ? "Linux kernel"
                    : programName(file, parsed.comm),
              ticks: parsed.ticks,
              memory: Math.max(0, resident - shared) * PAGE,
              ...(io === undefined ? {} : { disk: parseIo(io) }),
            };
          } catch {
            // It ended while we read.
            return undefined;
          }
        },
      ),
  );
  const found = processes.filter((item) => item !== undefined);
  const alive = new Set(found.map((item) => item.pid));
  for (const pid of known.keys()) if (!alive.has(pid)) known.delete(pid);
  return found.length === 0
    ? undefined
    : {
        at,
        cpu,
        processes: underStudios(found, studios),
        disks: await disks,
      };
}

/** Reads the programs, comparing with the last reading when it is recent: the pop-up asks every few seconds. */
export class Programs {
  #last: Reading | undefined;
  readonly #known = new Map<number, Known>();
  #reading: Promise<MachineDetail["programs"]> | undefined;

  /** `studios` names the process of each. */
  read(
    memoryUsed: number,
    studios: ReadonlyMap<number, string> = new Map(),
  ): Promise<MachineDetail["programs"]> {
    this.#reading ??= this.#read(memoryUsed, studios).finally(() => {
      this.#reading = undefined;
    });
    return this.#reading;
  }

  async #read(
    memoryUsed: number,
    studios: ReadonlyMap<number, string>,
  ): Promise<MachineDetail["programs"]> {
    let before = this.#last;
    const age = Date.now() - (before?.at ?? 0);
    if (before === undefined || age > STALE || age < WATCH) {
      before = await readProcesses(studios, this.#known);
      if (before === undefined) return undefined;
      await new Promise((resolve) => setTimeout(resolve, WATCH));
    }
    const after = await readProcesses(studios, this.#known);
    if (after === undefined) return undefined;
    this.#last = after;
    return busiest(before, after, memoryUsed, totalmem());
  }
}
