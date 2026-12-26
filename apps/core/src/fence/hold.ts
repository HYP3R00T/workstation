// The group of processes in which Linux itself holds what agents and studios run: their commands, Claude Code, studios'
// Core parts and the agents' browser may together use no more memory than the owner allows, whatever they do. Core and the
// app's window stay out of it, so that a program that runs wild ends there and not with them. It is systemd's work, which
// needs no rights of its own. Where there is no systemd to ask, as inside the fence of Workstation Dev, programs run as
// they are, and work only waits (room.ts). See docs/designs/limits.md.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { systemProgram } from "./system-programs.ts";

const run = promisify(execFile);
const ASK_MS = 5_000;

type Command = [program: string, args: string[]];

/** What one program may use, with all it starts. */
export type Share = {
  /** In bytes. */
  memory?: number | undefined;
  /** Processor threads. */
  threads?: number | undefined;
  /** At its limit all of it ends, not only its largest program. */
  whole?: boolean | undefined;
};

type Hold = {
  slice: string;
  /** Where the kernel says how the group stands. */
  folder: string;
  /** What starts a program in the group. */
  before: Command;
  /** That only the largest program ends at a limit. Before systemd 253 all of what was started together does. */
  onlyLargest: readonly string[];
};

let hold: Hold | undefined;

/** Makes the group for this Core, which `root`, its machine folder, names. Gives why it cannot, if so. */
export async function openHold(root: string): Promise<string | undefined> {
  hold = undefined;
  const runtime = process.env.XDG_RUNTIME_DIR;
  const [env, start, control] = ["env", "systemd-run", "systemctl"].map(
    systemProgram,
  );
  if (
    env === undefined ||
    start === undefined ||
    control === undefined ||
    runtime === undefined ||
    !existsSync(join(runtime, "systemd", "private"))
  )
    return "there is no systemd to ask here";
  // By its name it lies in `workstation.slice`, beside those of other Cores.
  const slice = `workstation-${createHash("sha256").update(root).digest("hex").slice(0, 10)}.slice`;
  const before: Command = [
    env,
    [
      // Some programs get an environment without it, and it is how systemd is found.
      `XDG_RUNTIME_DIR=${runtime}`,
      start,
      ...["--user", "--scope", "--quiet", "--collect", `--slice=${slice}`],
    ],
  ];
  const works = async (more: readonly string[]) => {
    await run(before[0], [...before[1], ...more, "--", "true"], {
      timeout: ASK_MS,
    });
    return more;
  };
  try {
    const onlyLargest = await works(["--property=OOMPolicy=continue"]).catch(
      () => works([]),
    );
    // Started by itself, it stays while nothing runs in it, and so does its count of what was ended.
    await run(control, ["--user", "start", slice], { timeout: ASK_MS });
    const { stdout } = await run(
      control,
      ["--user", "show", slice, "--property=ControlGroup", "--value"],
      { timeout: ASK_MS },
    );
    const folder = join("/sys/fs/cgroup", stdout.trim());
    if (stdout.trim() === "" || !existsSync(join(folder, "memory.max")))
      return "this computer does not count memory by group";
    hold = { slice, folder, before, onlyLargest };
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Whether Linux holds the group to its limit here. */
export const isHeld = (): boolean => hold !== undefined;

/** Sets what all of it may use together, in bytes; undefined is no limit. It counts at once. */
export async function holdTo(memory: number | undefined): Promise<void> {
  const control = systemProgram("systemctl");
  if (hold === undefined || control === undefined) return;
  await run(
    control,
    [
      ...["--user", "set-property", "--runtime", hold.slice],
      `MemoryMax=${memory ?? "infinity"}`,
      // Compressed memory is memory too, and a limit with a way round it is none.
      `MemorySwapMax=${memory === undefined ? "infinity" : 0}`,
      // When the processors are busy, the person's own programs come first.
      "CPUWeight=50",
    ],
    { timeout: ASK_MS },
  );
}

/** The command line that runs a program in the group, held to its own share too. As it is where there is no group. */
export function held([program, args]: Command, share: Share = {}): Command {
  if (hold === undefined) return [program, args];
  const { memory, threads, whole = false } = share;
  const [env, before] = hold.before;
  return [
    env,
    [
      ...before,
      ...(whole ? [] : hold.onlyLargest),
      ...(memory === undefined
        ? []
        : [`--property=MemoryMax=${memory}`, "--property=MemorySwapMax=0"]),
      ...(threads === undefined
        ? []
        : [`--property=CPUQuota=${threads * 100}%`]),
      "--",
      program,
      ...args,
    ],
  ];
}

const numbersIn = (path: string): Map<string, number> =>
  new Map(
    readFileSync(path, "utf8")
      .split("\n")
      .map((line) => line.split(" "))
      .map(([name = "", value]) => [name, Number(value)]),
  );

/** How many programs of the group Linux has ended for want of memory, since it was made. */
export function endedByLinux(): number {
  if (hold === undefined) return 0;
  try {
    return numbersIn(join(hold.folder, "memory.events")).get("oom_kill") ?? 0;
  } catch {
    return 0;
  }
}

/** What agents and studios use now, in bytes, without copies of files that go when room is needed. */
export function usedByWork(): number | undefined {
  try {
    if (hold === undefined) return usedBelow(process.pid);
    const now = numbersIn(join(hold.folder, "memory.stat"));
    const at = (name: string) => now.get(name) ?? 0;
    return at("anon") + at("shmem") + at("kernel") - at("slab_reclaimable");
  } catch {
    return undefined;
  }
}

/** The same without a group: what every program that this one started holds. Only Linux tells. */
function usedBelow(root: number): number | undefined {
  if (!existsSync("/proc/self/status")) return undefined;
  const children = new Map<number, number[]>();
  const memory = new Map<number, number>();
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const status = readFileSync(`/proc/${name}/status`, "utf8");
      const value = (key: string) =>
        Number(new RegExp(`^${key}:\\s+(\\d+)`, "m").exec(status)?.[1] ?? 0);
      const parent = value("PPid");
      children.set(parent, [...(children.get(parent) ?? []), Number(name)]);
      memory.set(Number(name), (value("RssAnon") + value("RssShmem")) * 1024);
    } catch {
      // It ended meanwhile.
    }
  }
  let sum = 0;
  const todo = [...(children.get(root) ?? [])];
  for (let pid = todo.pop(); pid !== undefined; pid = todo.pop()) {
    sum += memory.get(pid) ?? 0;
    todo.push(...(children.get(pid) ?? []));
  }
  return sum;
}

/** Core ends. What still runs in the group, such as a command left to finish, goes on in it. */
export async function closeHold(): Promise<void> {
  const last = hold;
  const control = systemProgram("systemctl");
  hold = undefined;
  if (last === undefined || control === undefined) return;
  const inUse = () =>
    /^populated 1$/m.test(
      readFileSync(join(last.folder, "cgroup.events"), "utf8"),
    );
  try {
    // What Core stopped just now may take a moment to be gone.
    for (let looks = 0; inUse(); looks += 1) {
      if (looks === 10) return;
      await delay(100);
    }
    await run(control, ["--user", "stop", last.slice], { timeout: ASK_MS });
    await run(control, ["--user", "revert", last.slice], { timeout: ASK_MS });
  } catch {
    // An empty group costs nothing.
  }
}
