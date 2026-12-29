// Keeps a heavy test run from slowing down the computer someone is working on. Vitest asks it before each run, whoever
// started it: vitest.config.ts names it as what puts the test files in order, the one place that knows how many there
// are before any starts. A small run goes on as it is. See docs/develop/development.md#tests.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { BaseSequencer, type TestSpecification } from "vitest/node";

/** More files than this are a heavy run. */
const SMALL = 25;

/** The owner's own way past a busy computer. No agent sets it. */
const ANYWAY = "WORKSTATION_TESTS_ANYWAY";
/** Says that this run was put inside the limits, so that it is not tried forever. */
const LIMITED = "WORKSTATION_TESTS_LIMITED";

/** What else wants the processor comes first, and half of it stays free. */
const LIMITS = [
  ...["--user", "--scope", "--quiet", "--collect", "--nice=10"],
  ...["-p", "MemoryMax=5G", "-p", "MemorySwapMax=1G", "-p", "CPUWeight=20"],
  ...["-p", `CPUQuota=${availableParallelism() * 50}%`],
];

/** In percent of the last minute, how long something waited for it. A desktop in normal use stays below 5. */
const BUSY = { cpu: 20, memory: 5, io: 20 } as const;
/** In °C. A processor at rest is far below, and one that works for minutes is above. */
const HOT = 85;
const COOLS_MS = 5_000;

export type Load = {
  cpu?: number | undefined;
  memory?: number | undefined;
  io?: number | undefined;
  /** The lowest of some seconds: one short piece of work heats a processor too. */
  temperature?: number | undefined;
};

/** Why a heavy run has to wait, if it has to. What this computer does not say does not count. */
export function whyBusy(load: Load): string | undefined {
  const names = { cpu: "processor", memory: "memory", io: "disk" };
  for (const kind of ["cpu", "memory", "io"] as const) {
    const waited = load[kind] ?? 0;
    if (waited >= BUSY[kind])
      return `programs waited for the ${names[kind]} ${Math.round(waited)}% of the last minute`;
  }
  const { temperature = 0 } = load;
  return temperature >= HOT
    ? `the processor is at ${Math.round(temperature)} °C, so something heavy is running`
    : undefined;
}

/** Whether a run of these files, given by their projects' names, is heavy. */
export const isHeavy = (projects: readonly string[]): boolean =>
  projects.length > SMALL || projects.includes("core-long");

/** The average of the last minute in a file of /proc/pressure. */
export function pressureIn(text: string): number | undefined {
  const found = /^some .*\bavg60=([\d.]+)/m.exec(text)?.[1];
  return found === undefined ? undefined : Number(found);
}

function read(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return undefined;
  }
}

/** Where the processor's own thermometer is read: Intel's or AMD's. */
function thermometer(): string | undefined {
  const all = "/sys/class/hwmon";
  if (!existsSync(all)) return undefined;
  return readdirSync(all)
    .map((name) => join(all, name))
    .filter((at) =>
      ["coretemp", "k10temp", "zenpower"].includes(
        read(join(at, "name")) ?? "",
      ),
    )
    .map((at) => join(at, "temp1_input"))
    .find((path) => read(path) !== undefined);
}

async function temperature(): Promise<number | undefined> {
  const path = thermometer();
  if (path === undefined) return undefined;
  let lowest = Number.POSITIVE_INFINITY;
  for (const end = Date.now() + COOLS_MS; Date.now() < end; await delay(500)) {
    lowest = Math.min(lowest, Number(read(path)) / 1000);
    if (lowest < HOT) break;
  }
  return lowest;
}

async function load(): Promise<Load> {
  const of = (kind: string) => pressureIn(read(`/proc/pressure/${kind}`) ?? "");
  return {
    cpu: of("cpu"),
    memory: of("memory"),
    io: of("io"),
    temperature: await temperature(),
  };
}

/** Whether Linux holds this process to some share of the processor and of memory. */
function isLimited(): boolean {
  const group = /^0::(\/.*)$/m.exec(read("/proc/self/cgroup") ?? "")?.[1];
  let memory = false;
  let cpu = false;
  for (let at = group ?? "/"; at !== "/"; at = dirname(at)) {
    const limit = (name: string) =>
      read(join("/sys/fs/cgroup", at, name)) ?? "max";
    memory ||= !limit("memory.max").startsWith("max");
    cpu ||= !limit("cpu.max").startsWith("max");
  }
  return memory && cpu;
}

/** Starts this same command again inside the limits, in place of this process: same id, same terminal. */
function startLimited(): void {
  const runtime =
    process.env.XDG_RUNTIME_DIR ?? `/run/user/${process.getuid?.()}`;
  // Inside Workstation's fence there is no way to systemd.
  if (
    process.env[LIMITED] !== undefined ||
    !existsSync(join(runtime, "systemd/private"))
  )
    return;
  const command = [
    process.execPath,
    ...process.execArgv,
    ...process.argv.slice(1),
  ];
  process.execve?.(
    "/usr/bin/env",
    ["env", "systemd-run", ...LIMITS, "--", ...command],
    { ...process.env, XDG_RUNTIME_DIR: runtime, [LIMITED]: "1" },
  );
}

/**
 * Takes the one place there is for a heavy run on this computer. It is a name that Linux keeps while this process lives,
 * not a file, so nothing is left behind however it ends.
 */
const takePlace = () =>
  new Promise<boolean>((done) => {
    const place = createServer();
    place.once("error", () => done(false));
    place.listen("\0workstation-heavy-tests", () => {
      place.unref();
      done(true);
    });
  });

function stop(why: string): never {
  console.error(`\nNo test was run: ${why}\n`);
  process.exit(1);
}

let mayRun = false;

async function guard(files: readonly TestSpecification[]): Promise<void> {
  // Only a computer with systemd that someone works on. A watch that was let through goes on, and keeps the place.
  if (
    mayRun ||
    process.env.GITHUB_ACTIONS === "true" ||
    !existsSync("/run/systemd/system") ||
    !isHeavy(files.map(({ project }) => project.name))
  )
    return;
  const heavy = `${files.length} test files are a heavy run`;
  if (!isLimited()) {
    startLimited();
    stop(
      `${heavy}, and its limits cannot be set from here. Run only the files of what changed, as in pnpm exec vitest run usage/ (GitHub runs all of them on a pull request).`,
    );
  }
  if (!(await takePlace()))
    stop(
      `${heavy}, and another one is running on this computer. Wait until it has ended.`,
    );
  const busy = process.env[ANYWAY] === "1" ? undefined : whyBusy(await load());
  if (busy !== undefined)
    stop(
      `${heavy}, and this computer is busy: ${busy}. Try again later, or run only the files of what changed.`,
    );
  mayRun = true;
}

export class Guarded extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    await guard(files);
    return super.sort(files);
  }
}
