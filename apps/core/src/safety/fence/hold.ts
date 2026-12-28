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
import { systemProgram } from "../../base/shared/system-programs.ts";

const run = promisify(execFile);
const ASK_MS = 5_000;

type Command = [program: string, args: string[]];

/** What a program may use with all it starts, or a group of them; what is left out has no limit. */
export type Share = {
  /** In bytes. */
  memory?: number | undefined;
  /** Processor threads. */
  threads?: number | undefined;
};

/** Whose a program is, which says what group it is in. */
export type Whose = {
  /** A project's id, or where it is found from. */
  project?: string | undefined;
  folder?: string | undefined;
  conversation?: number | undefined;
  /** The studio whose Core part it is. */
  studio?: string | undefined;
};

/** The group of everything, of a project, or of a studio's Core part. */
export type Group = "all" | `project:${string}` | `studio:${string}`;

type Hold = {
  slice: string;
  /** Where the kernel says how the group stands. */
  folder: string;
  /** What starts a program in the group. */
  before: Command;
  /** What this systemd knows of `EXTRAS`. */
  extras: readonly string[];
};

/** Only the largest program ends at a limit: before systemd 253, all of what was started together does. */
const ONLY_LARGEST = "--property=OOMPolicy=continue";
/** Leaves a command as it was written: from systemd 254 on, it puts in what it takes for variables, such as `${name}`. */
const AS_WRITTEN = "--expand-environment=no";
const EXTRAS: [string[], string[], string[]] = [
  [AS_WRITTEN, ONLY_LARGEST],
  [ONLY_LARGEST],
  [],
];

let hold: Hold | undefined;
let projectOf: (whose: Whose) => string | undefined = () => undefined;
/** The scopes of studios' Core parts, by group: each start has a new one. */
const scopes = new Map<Group, { name: string; folder: string }>();
let started = 0;

/** Says how the project of a program is found from its folder or conversation. */
export function findsProject(find: typeof projectOf): void {
  projectOf = find;
}

const short = (text: string): string =>
  createHash("sha256").update(text).digest("hex").slice(0, 10);

/** Inside this Core's group by its name: a dash is a step down. */
const sliceOf = (all: string, project: string): string =>
  `${all.slice(0, -".slice".length)}-${short(project)}.slice`;

/** The systemd unit of a group and its folder; undefined where it has none now. */
function unitOf(group: Group) {
  if (hold === undefined) return undefined;
  if (group === "all") return { name: hold.slice, folder: hold.folder };
  if (group.startsWith("studio:")) return scopes.get(group);
  const name = sliceOf(hold.slice, group.slice("project:".length));
  return { name, folder: join(hold.folder, name) };
}

/** Makes the group for this Core, which `root`, its machine folder, names. Gives why it cannot, if so. */
export async function openHold(root: string): Promise<string | undefined> {
  hold = undefined;
  scopes.clear();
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
  const slice = `workstation-${short(root)}.slice`;
  const before: Command = [
    env,
    [
      // Some programs get an environment without it, and it is how systemd is found.
      `XDG_RUNTIME_DIR=${runtime}`,
      start,
      ...["--user", "--scope", "--quiet", "--collect"],
    ],
  ];
  const works = async (more: readonly string[]) => {
    await run(
      before[0],
      [...before[1], `--slice=${slice}`, ...more, "--", "true"],
      {
        timeout: ASK_MS,
      },
    );
    return more;
  };
  try {
    const [newest, older, oldest] = EXTRAS;
    const extras = await works(newest)
      .catch(() => works(older))
      .catch(() => works(oldest));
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
    hold = { slice, folder, before, extras };
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Whether Linux holds the group to its limit here. */
export const isHeld = (): boolean => hold !== undefined;

/** Sets what a group may use. It counts at once, also for what runs. */
export async function holdTo(
  group: Group,
  { memory, threads }: Share,
): Promise<void> {
  const control = systemProgram("systemctl");
  const unit = unitOf(group);
  if (unit === undefined || control === undefined) return;
  await run(
    control,
    [
      ...["--user", "set-property", "--runtime", unit.name],
      `MemoryMax=${memory ?? "infinity"}`,
      // Compressed memory is memory too, and a limit with a way round it is none.
      `MemorySwapMax=${memory === undefined ? "infinity" : 0}`,
      `CPUQuota=${threads === undefined ? "" : `${threads * 100}%`}`,
      // When the processors are busy, the person's own programs come first.
      ...(group === "all"
        ? [
            `CPUWeight=${memory === undefined && threads === undefined ? 100 : 50}`,
          ]
        : []),
    ],
    { timeout: ASK_MS },
  );
}

/**
 * The command line that runs a program in its group. As it is where there is no group. `share` is its own, inside the
 * group's, and with `whole` all of it ends at that limit, not only its largest program.
 */
export function held(
  [program, args]: Command,
  whose: Whose = {},
  share: Share & { whole?: boolean } = {},
): Command {
  if (hold === undefined) return [program, args];
  const [env, before] = hold.before;
  const project = whose.project ?? projectOf(whose);
  const slice =
    project === undefined ? hold.slice : sliceOf(hold.slice, project);
  started += 1;
  const unit =
    whose.studio === undefined
      ? undefined
      : `${hold.slice.slice(0, -".slice".length)}-studio-${process.pid}-${started}.scope`;
  if (unit !== undefined)
    scopes.set(`studio:${whose.studio}`, {
      name: unit,
      folder: join(
        hold.folder,
        ...(project === undefined ? [] : [slice]),
        unit,
      ),
    });
  return [
    env,
    [
      ...before,
      `--slice=${slice}`,
      ...(unit === undefined ? [] : [`--unit=${unit}`]),
      ...hold.extras.filter(
        (one) => one !== ONLY_LARGEST || share.whole !== true,
      ),
      ...(share.memory === undefined
        ? []
        : [
            `--property=MemoryMax=${share.memory}`,
            "--property=MemorySwapMax=0",
          ]),
      ...(share.threads === undefined
        ? []
        : [`--property=CPUQuota=${share.threads * 100}%`]),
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

/**
 * What a group uses now, in bytes, without copies of files that go when room is needed. Undefined where nothing says:
 * without systemd only everything together is known.
 */
export function usedBy(group: Group): number | undefined {
  const unit = unitOf(group);
  try {
    if (unit === undefined)
      return hold === undefined && group === "all"
        ? usedBelow(process.pid)
        : undefined;
    const now = numbersIn(join(unit.folder, "memory.stat"));
    const at = (name: string) => now.get(name) ?? 0;
    return at("anon") + at("shmem") + at("kernel") - at("slab_reclaimable");
  } catch {
    // Nothing of it runs.
    return group === "all" ? undefined : 0;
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
  scopes.clear();
  projectOf = () => undefined;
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
