// The fence round every program Core starts for an agent, a hook, a widget or a studio, and round the ones it starts on
// files an agent could have changed, such as git. Inside, everything of the owner's is there to read, and some of it to
// change (reach.ts), except what would let a program give the owner's yes for them: Core's keys, records and database,
// browsers' sign-ins, most devices, and the ways to have something else run a program outside the fence (the desktop,
// systemd, Docker, tmux). It is bubblewrap's work, which needs no rights of its own. It is always on; the sandbox a
// project can ask for goes over it (sandbox.ts).
//
// See docs/designs/safety.md for what it stops and what it does not.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { systemProgram } from "../../base/shared/system-programs.ts";
import { devices } from "./devices.ts";
import { guardedPaths, keyPlaces, realSync, within } from "./guard.ts";
import {
  homeNow,
  inTemp,
  knownHosts,
  outermost,
  places,
  temps,
} from "./reach.ts";
import { boxed, joins, type Sandbox, sandboxOf } from "./sandbox.ts";
import { openSound, SOUND } from "./sound.ts";
import type { Sound } from "./sound-filter.ts";
import { startsWithin } from "./starts.ts";

export type FenceState = { on: true } | { on: false; why: string };

let state: FenceState | undefined;
let bwrap = "bwrap";
/** Holds the filtered ways to the desktop bus and to the sound server, and copies of a few system files. */
let place: string | undefined;
let bus: ChildProcess | undefined;

const RUNTIME = process.env.XDG_RUNTIME_DIR;
/** The same in a project's sandbox, and with its network limited. */
const BOX_KEPT = /^(gnupg|keyring|p11-kit|pnpm-.*)$/;
const LIMITED_KEPT = /^keyring$/;
const ALONE_KEPT = /^$/;
/** What programs may use of the folder where the desktop's sockets are. */
const RUNTIME_KEPT = /^(gnupg|keyring|p11-kit|pnpm-.*|dconf)$/;
/** On the desktop bus: passwords kept in the keyring, which git and gh use, and notifications. */
const BUS_NAMES = ["org.freedesktop.secrets", "org.freedesktop.Notifications"];
const SSH = "/etc/ssh/ssh_config.d";
/** A program told of a display or a terminal it cannot reach fails in odd ways. */
const LEFT_OUT = [
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "HYPRLAND_INSTANCE_SIGNATURE",
  "SWAYSOCK",
  "I3SOCK",
  "TMUX",
  "TMUX_PANE",
  "KITTY_LISTEN_ON",
  "WEZTERM_UNIX_SOCKET",
];

/** Tries the fence once, and says whether it works here. */
export async function openFence(): Promise<FenceState> {
  if (state !== undefined) return state;
  const program = systemProgram("bwrap");
  if (program === undefined) {
    // One in a folder of the owner's would not hold: an agent could put its own in its place.
    state = {
      on: false,
      why: "bubblewrap is not installed among the system's programs",
    };
    return state;
  }
  bwrap = program;
  const works = await new Promise<string | undefined>((resolve) => {
    execFile(
      program,
      ["--bind", "/", "/", ...devices(), "--tmpfs", tmpdir(), "--", "true"],
      { timeout: 5000 },
      (error, _out, err) =>
        resolve(error === null ? undefined : err.trim() || error.message),
    );
  });
  if (works !== undefined) {
    state = { on: false, why: works };
    return state;
  }
  place = mkdtempSync(join(RUNTIME ?? tmpdir(), "workstation-"));
  process.on("exit", () => {
    bus?.kill();
    if (place !== undefined) rmSync(place, { recursive: true, force: true });
  });
  copySshConfig(place);
  await openBus(place);
  if (RUNTIME !== undefined) await openSound(place, RUNTIME);
  // pnpm makes a new store elsewhere when it can make no links from its own, as between two folders of the fence.
  // Told where its store is it stays there, and copies: at no cost where the disk can share what copies have in common.
  const store = join(homedir(), ".local/share/pnpm/store");
  if (existsSync(store)) process.env.pnpm_config_store_dir ??= store;
  // rtk keeps what it leaves out of a command's output, for `rtk recall`, in a folder that is to read only inside: it
  // would drop it without a word. Among the caches it can write, and a sandbox has its own there.
  const rtk = join(homedir(), ".cache/rtk");
  process.env.RTK_DB_PATH ??= join(rtk, "history.db");
  process.env.RTK_RECALL_DB ??= join(rtk, "recall.db");
  state = { on: true };
  return state;
}

export const fenceState = (): FenceState =>
  state ?? { on: false, why: "It has not started." };

/** ssh refuses system files that seem to belong to nobody, as root's do inside. */
function copySshConfig(to: string): void {
  // Inside a fence they are the user's already. Nothing could be put there either once what made that fence has ended,
  // as the command that starts Workstation Dev has.
  if (statSync(SSH, { throwIfNoEntry: false })?.uid !== 0) return;
  mkdirSync(join(to, "ssh"));
  for (const name of readdirSync(SSH))
    try {
      writeFileSync(join(to, "ssh", name), readFileSync(join(SSH, name)));
    } catch {
      // Not for this user to read either.
    }
}

/** Starts the filter for the desktop bus. Without it, the bus is not there at all. */
async function openBus(to: string): Promise<void> {
  const address =
    process.env.DBUS_SESSION_BUS_ADDRESS ??
    (RUNTIME === undefined ? undefined : `unix:path=${join(RUNTIME, "bus")}`);
  const proxy = systemProgram("xdg-dbus-proxy");
  if (address === undefined || proxy === undefined) return;
  const child = spawn(
    proxy,
    [
      "--fd=3",
      address,
      join(to, "bus"),
      "--filter",
      ...BUS_NAMES.map((name) => `--talk=${name}`),
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe"] },
  );
  await new Promise<void>((resolve) => {
    child.once("error", () => resolve());
    child.once("exit", () => resolve());
    // It writes a byte when it is ready, and ends when Core's end closes.
    child.stdio[3]?.once("data", () => {
      bus = child;
      resolve();
    });
  });
  child.unref();
  (child.stdio[3] as { unref?(): void } | null)?.unref?.();
}

const canWrite = (path: string) => {
  try {
    accessSync(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

/** The folders above a guarded one that could be renamed, which would leave the guard behind. Outermost first. */
function pinned(paths: readonly string[]): string[] {
  const found = new Set<string>();
  for (const path of paths)
    for (let at = dirname(path); at !== dirname(at); at = dirname(at)) {
      if (!canWrite(dirname(at))) break;
      found.add(at);
    }
  return [...found].sort((a, b) => a.length - b.length);
}

let browsers: { at: number; paths: string[] } = { at: 0, paths: [] };

/** The profiles of browsers, whole, and the cookies of other programs built like one. */
function signIns(): string[] {
  if (Date.now() - browsers.at < 60_000) return browsers.paths;
  const home = homedir();
  const found = [".mozilla", ".zen", ".librewolf", ".floorp", ".waterfox"].map(
    (name) => join(home, name),
  );
  const list = (folder: string) => {
    try {
      return readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(folder, entry.name));
    } catch {
      return [];
    }
  };
  const look = (folder: string, depth: number) => {
    const inside = list(folder);
    if (
      existsSync(join(folder, "Local State")) &&
      inside.some((profile) => existsSync(join(profile, "Login Data")))
    ) {
      found.push(folder);
      return;
    }
    for (const name of ["Cookies", "Network/Cookies"])
      if (existsSync(join(folder, name))) found.push(join(folder, name));
    if (depth > 0) for (const next of inside) look(next, depth - 1);
  };
  for (const folder of list(join(home, ".config"))) look(folder, 2);
  browsers = { at: Date.now(), paths: found.filter(existsSync) };
  return browsers.paths;
}

/** Nothing there any more, for a folder, a file or a socket. What is written to an `empty` folder is dropped. */
const without = (path: string, empty = false): string[] =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory()
    ? [
        ...["--perms", "0700", "--tmpfs", path],
        ...(empty ? [] : ["--remount-ro", path]),
      ]
    : ["--ro-bind", "/dev/null", path];

/**
 * The same for a socket whose program may end before the fence is made, and take the folder it is in along: a mount
 * there would then fail, and what was to run with it. The way to `/dev/null` leads through that folder, so bubblewrap
 * passes over it when the folder is gone, and there is nothing left to close.
 */
const withoutSocket = (path: string): string[] => {
  const folder = dirname(path);
  const up = "/..".repeat(folder.split("/").filter(Boolean).length);
  return ["--ro-bind-try", `${folder}${up}/dev/null`, path];
};

/**
 * Sockets on which a program outside does what it is told: tmux, Docker and its like, Herdr, the ssh server systemd keeps
 * for this computer itself, and the one on which a browser that is started again tells the first what to open.
 */
function tellers(): string[] {
  // Browsers leave dead ones behind by the thousand: only those that something listens on.
  const listening = /^\S+ \S+ \S+ 00010000 .* (\/.*\/SingletonSocket)$/gm;
  const browsers = [
    ...readFileSync("/proc/net/unix", "utf8").matchAll(listening),
  ].map(([, path = ""]) => path);
  return [
    "/tmp/.X11-unix",
    `${process.env.TMUX_TMPDIR ?? "/tmp"}/tmux-${process.getuid?.() ?? 0}`,
    "/run/docker.sock",
    "/run/podman",
    "/run/containerd",
    "/run/ssh-unix-local",
    join(homedir(), ".config/herdr-app/herdr-app.sock"),
    ...browsers,
  ].filter(existsSync);
}

const bind = (path: string) => ["--bind", path, path];
const readOnlyAt = (path: string) => ["--ro-bind", path, path];

/** The ordinary view of the disk: all of it to read, and `write` and temporary folders to change. */
const ordinary = (write: string[]): ReturnType<typeof boxed> => ({
  view: [
    ...readOnlyAt("/"),
    ...devices(),
    // Programs that make a sandbox of their own, as browsers do, write there.
    ...bind("/proc"),
    ...temps().flatMap(bind),
    // It may lie in one of those, as in a test.
    ...readOnlyAt(homeNow()),
    ...write.flatMap(bind),
  ],
  out: [],
  last: [],
  write,
  opens: (path) =>
    inTemp(path) || write.some((at) => path !== at && within(path, at)),
  shows: () => true,
  apart: () => false,
});

function mounts(
  box: ReturnType<typeof boxed>,
  keep: RegExp,
  sound: Sound | undefined,
  /** Whether ssh may note the computers it meets for the owner. */
  notes: boolean,
  /** What stays closed in there besides. */
  closed: readonly string[],
): string[] {
  // This comes first, so that what the fence takes out stays out, also in a folder that may be changed.
  const args = [...box.view];
  if (RUNTIME !== undefined && existsSync(RUNTIME)) {
    const kept = readdirSync(RUNTIME).filter((name) => keep.test(name));
    args.push("--perms", "0700", "--tmpfs", RUNTIME);
    for (const name of kept)
      args.push("--bind-try", join(RUNTIME, name), join(RUNTIME, name));
    if (bus?.exitCode === null && place !== undefined && keep !== ALONE_KEPT)
      args.push("--bind", join(place, "bus"), join(RUNTIME, "bus"));
    if (sound !== undefined && place !== undefined)
      args.push("--bind-try", join(place, sound), join(RUNTIME, SOUND));
  }
  if (place !== undefined && existsSync(join(place, "ssh")))
    args.push("--ro-bind", join(place, "ssh"), SSH);
  const shown = (paths: readonly string[]) =>
    paths.filter((path) => existsSync(path) && box.shows(path));
  const all = guardedPaths();
  const hidden = shown(all.hidden);
  const readOnly = [
    ...shown(all.readOnly),
    ...closed,
    // Elsewhere they are to read only anyway, or not there.
    ...shown(keyPlaces()).filter((path) =>
      box.write.some((at) => within(path, at)),
    ),
  ];
  // Only in a folder that may be changed could one around them be renamed.
  for (const path of pinned([...hidden, ...readOnly]))
    if (box.opens(path)) args.push(...bind(path));
  for (const path of readOnly) args.push(...readOnlyAt(path));
  if (notes && existsSync(knownHosts()))
    args.push(...bind(realSync(knownHosts())));
  // From here on things are taken out. That comes last: a folder mounted above would show again what is in it.
  args.push(...box.out);
  for (const path of tellers())
    if (box.shows(path) && !box.apart(path)) {
      const real = realSync(path);
      args.push(
        ...(path.endsWith("/SingletonSocket")
          ? withoutSocket(real)
          : without(real)),
      );
    }
  for (const path of hidden) args.push(...without(path));
  // A browser started inside finds an empty profile there, which it can use.
  for (const path of shown(signIns())) args.push(...without(path, true));
  for (const name of LEFT_OUT) args.push("--unsetenv", name);
  args.push(...box.last);
  return args;
}

/** One process and what it starts, with no way out: a network of its own does, which nothing else joins. */
export const closed = ({ alone, sites }: Sandbox): boolean =>
  alone === true && sites?.length === 0;

/**
 * The command line that runs a program inside the fence. Where there is none, the program as it is. It ends with Core
 * unless it `outlives` it. What runs for a project's `folder` is held to that project's sandbox, and is refused where
 * the sandbox cannot be made; elsewhere it may change what reach.ts says, with what the owner said yes to in its
 * `conversation`. `write` adds folders Core needs changed there, such as a new worktree's. `open` lets this one program
 * change also what no agent may, as when a version of the app is built.
 */
export function fenced(
  program: string,
  args: readonly string[],
  {
    outlives = false,
    folder,
    conversation,
    write = [],
    open = [],
    sandbox = sandboxOf(folder, conversation),
  }: {
    outlives?: boolean;
    folder?: string | undefined;
    conversation?: number | undefined;
    write?: readonly string[];
    open?: readonly string[];
    /** Its own, in place of the folder's. */
    sandbox?: Sandbox | undefined;
  } = {},
): [program: string, args: string[]] {
  if (state?.on !== true) {
    if (sandbox !== undefined)
      throw new Error(
        `This project's work runs in a sandbox, which this computer cannot make: ${state?.why ?? "it has not started"}. Ask the person: the switch is in the project's settings.`,
      );
    return [program, [...args]];
  }
  const run: [string, string[]] = [
    bwrap,
    [
      ...mounts(
        sandbox === undefined
          ? ordinary(
              outermost([
                ...places(conversation),
                ...write.filter(existsSync).map(realSync),
              ]),
            )
          : boxed({ ...sandbox, write: [...sandbox.write, ...write] }),
        sandbox === undefined
          ? RUNTIME_KEPT
          : sandbox.alone === true
            ? ALONE_KEPT
            : sandbox.sites === undefined
              ? BOX_KEPT
              : LIMITED_KEPT,
        sandbox === undefined ? "play" : sandbox.sound,
        sandbox === undefined,
        sandbox?.alone === true
          ? startsWithin(sandbox.write.map(realSync))
          : [],
      ),
      ...open.flatMap((path) => ["--bind", path, path]),
      ...(sandbox !== undefined && closed(sandbox) ? ["--unshare-net"] : []),
      ...(outlives ? [] : ["--die-with-parent"]),
      "--",
      program,
      ...args,
    ],
  ];
  if (sandbox?.sites === undefined || closed(sandbox)) return run;
  const net = joins.get(sandbox.scratch);
  const nsenter = systemProgram("nsenter");
  if (net === undefined || nsenter === undefined)
    throw new Error(
      "This project's network is limited, and that limit is not in place yet. Try again in a moment.",
    );
  return [
    nsenter,
    [
      ...["--preserve-credentials", "--user", "--net", "--target", String(net)],
      "--",
      ...run.flat(),
    ],
  ];
}
