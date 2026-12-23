// The sandbox a project can ask for, over the fence every program has: what runs in the project's folders changes only
// those, a temporary folder and tool caches of its own, sees nothing else that lies open in the owner's home, and
// neither sees nor stops other programs. It goes by the folder something runs in, so commands, hooks, tools from files,
// MCP servers, the agents' browser and git that Core runs there are all held to it, without each knowing of projects.
//
// See docs/designs/safety.md for what it stops and what it does not.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { devices } from "./devices.ts";
import { NotForAgents, type Rule, realSync, rules, within } from "./guard.ts";
import type { Sound } from "./sound-filter.ts";

export type Sandbox = {
  /** Its own folder, for what is temporary and for caches. The same path leads there from inside and outside. */
  scratch: string;
  /** Folders it may change. */
  write: readonly string[];
  /** Folders it may read that would otherwise not be there. */
  read: readonly string[];
  /** The only sites it may reach, none when empty (network.ts). Left out, the network is open. */
  sites?: readonly string[] | undefined;
  /** Of the owner's home, only what `read` and `write` name is there, and nothing they are signed in to: a studio's. */
  alone?: boolean;
  /** What it may do with sound (sound.ts); nothing when left out. */
  sound?: Sound;
};

/** The process that holds a sandbox's closed-off network open, by the sandbox's own folder. */
export const joins = new Map<string, number>();
/** Where the way out is in there. */
export const PROXY_PORT = 19131;
const PROXY = `http://127.0.0.1:${PROXY_PORT}`;
/** What was refused lately, for the agent to be told. */
export const refusedSites: { scratch: string; host: string; at: number }[] = [];
/** Told of each refusal at once, by the sandbox's own folder. */
export const onRefused = new Map<string, (host: string) => void>();

const HOME = realSync(homedir());
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;

/** One per Core in this process, asked at every use, so a switch applies to the next command. */
const sources = new Set<() => readonly Sandbox[]>();

/** Holds what runs in these folders to their sandboxes until the returned function is called. */
export function holdSandboxes(source: () => readonly Sandbox[]): () => void {
  sources.add(source);
  return () => sources.delete(source);
}

/**
 * The sandbox for what runs in `folder`: that of the nearest folder around it which has one, or, in a worktree, that of
 * its repository, which may change the worktree too.
 */
export function sandboxOf(folder: string | undefined): Sandbox | undefined {
  if (folder === undefined || sources.size === 0) return undefined;
  const real = realSync(folder);
  const found = around(real);
  if (found !== undefined) return found;
  const tree = gitFolderOf(real);
  const of = tree && around(tree.git);
  return of && { ...of, write: [...of.write, tree.top] };
}

function around(real: string): Sandbox | undefined {
  let found: { sandbox: Sandbox; depth: number } | undefined;
  for (const source of sources)
    for (const sandbox of source())
      for (const place of sandbox.write) {
        const at = realSync(place);
        if (within(real, at) && at.length > (found?.depth ?? 0))
          found = { sandbox, depth: at.length };
      }
  return found?.sandbox;
}

/** What tools keep between runs. Each project has its own, so nothing left in one runs in another or for the owner. */
function caches(): string[] {
  const pnpm = process.env.PNPM_HOME;
  return [
    ".cache",
    ".npm",
    ".bun/install",
    ".cargo/git",
    ".cargo/registry",
    ".local/share/pnpm/store",
    ".local/state/pnpm",
    "go/pkg",
  ]
    .map((name) => join(HOME, name))
    .concat(pnpm === undefined ? [] : [join(pnpm, "store")])
    .filter((path) => existsSync(path) && realSync(path) === path);
}
/** In ~/.cache, programs that were put there to be run. They are there to read. */
const PROGRAMS = ["ms-playwright", "puppeteer", "mise"];

/** What lies open in the owner's home and on other disks: their documents and other projects. Tools use dot folders. */
function open(alone = false): string[] {
  const found = ["/mnt", "/media", "/run/media"].filter(existsSync);
  if (alone) return [...found, HOME];
  for (const entry of readdirSync(HOME, { withFileTypes: true }))
    if (
      !entry.name.startsWith(".") &&
      (entry.isDirectory() || entry.isFile()) &&
      !caches().some((path) => within(path, join(HOME, entry.name)))
    )
      found.push(join(HOME, entry.name));
  return found;
}

/**
 * The repository's own folder when it lies outside `folder`, as for a worktree. A `.git` file is the project's to
 * change, so what it names counts only when the repository names it back.
 */
function gitFolderOf(folder: string): { git: string; top: string } | undefined {
  for (let at = folder; ; at = dirname(at)) {
    const dot = join(at, ".git");
    const found = lstatSync(dot, { throwIfNoEntry: false });
    if (found?.isDirectory())
      return at === folder ? undefined : { git: dot, top: at };
    if (found?.isFile()) {
      try {
        const named = /^gitdir: (.+)$/m.exec(readFileSync(dot, "utf8"))?.[1];
        if (named === undefined) return undefined;
        const own = realSync(resolve(at, named));
        const back = readFileSync(join(own, "gitdir"), "utf8").trim();
        const common = dirname(dirname(own));
        return realSync(back) === realSync(dot) &&
          own.startsWith(`${common}/worktrees/`)
          ? { git: common, top: at }
          : undefined;
      } catch {
        return undefined;
      }
    }
    if (at === dirname(at) || at === HOME) return undefined;
  }
}

/** The folders it may change, as they really are, with those outside that git keeps its work in. */
function writable(sandbox: Sandbox): string[] {
  const own = sandbox.write.filter(existsSync).map(realSync);
  const git = own.flatMap((folder) => gitFolderOf(folder)?.git ?? []);
  return [...new Set([...own, ...git])];
}

const reads = (sandbox: Sandbox) =>
  sandbox.read.filter(existsSync).map(realSync);

/** Where its temporary folder is. It is /tmp inside. */
export const tempOf = (sandbox: Sandbox): string => {
  const path = join(realSync(sandbox.scratch), "tmp");
  mkdirSync(path, { recursive: true, mode: 0o700 });
  return path;
};

const TMP = ["/tmp", "/var/tmp"];

/** What a path in it means outside: its /tmp is a folder of its own, unless the project itself lies there. */
export function fromInside(sandbox: Sandbox, path: string): string {
  const real = realSync(path);
  if ([...writable(sandbox), ...reads(sandbox)].some((at) => within(real, at)))
    return path;
  const tmp = TMP.find((at) => within(path, at));
  return tmp === undefined
    ? path
    : join(tempOf(sandbox), path.slice(tmp.length));
}

/** Whether Core's own file tools may do this for an agent there: the same as its commands may. */
export function allows(
  sandbox: Sandbox,
  real: string,
  change: boolean,
): boolean {
  const inside = (folders: readonly string[]) =>
    folders.some((at) => within(real, at));
  if (inside([...writable(sandbox), tempOf(sandbox)])) return true;
  if (change) return false;
  return (
    inside(reads(sandbox)) ||
    !inside([...open(), dirname(realSync(sandbox.scratch)), "/proc", "/run"])
  );
}

/** The same as a rule for the file tools (guard.ts). */
export const ruleOf =
  (sandbox: Sandbox): Rule =>
  (real, change) => {
    if (!allows(sandbox, real, change))
      throw new NotForAgents(real, change, boxNote(sandbox));
  };

rules.of = (folder) => {
  const sandbox = sandboxOf(folder);
  return sandbox && ruleOf(sandbox);
};

/** Removes what its commands left in the temporary folder some days ago. */
export function clearTemp(sandbox: Sandbox): void {
  const folder = tempOf(sandbox);
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    const { mtimeMs } = lstatSync(path);
    if (Date.now() - mtimeMs > KEEP_MS)
      rmSync(path, { recursive: true, force: true });
  }
}

/** The view of the disk a program in it has, before the fence takes its own part out. */
export function boxed(sandbox: Sandbox): {
  view: string[];
  /** What it leaves out again of the folders it may use. */
  out: string[];
  last: string[];
  write: string[];
  /** Whether a path of the owner's is there at all, or lies above something that is. */
  shows(path: string): boolean;
  /** Whether it is in a temporary folder, of which there is another inside. */
  apart(path: string): boolean;
} {
  const scratch = realSync(sandbox.scratch);
  const temp = tempOf(sandbox);
  const view = [
    ...["--ro-bind", "/", "/"],
    ...devices(),
    // Its own list of programs: it cannot see or stop others, and what it started ends with it.
    ...["--unshare-ipc", "--unshare-pid", "--proc", "/proc"],
  ];
  const out: string[] = [];
  const last: string[] = [];
  const empty = (path: string, to = view) => {
    if (statSync(path).isDirectory()) {
      to.push("--perms", "0700", "--tmpfs", path);
      last.push("--remount-ro", path);
    } else to.push("--ro-bind", "/dev/null", path);
  };
  if (sandbox.sites !== undefined) {
    // Services there, such as the one that looks up names, would ask the network for it.
    empty("/run");
    for (const path of ["/run/current-system", "/run/opengl-driver"])
      if (existsSync(path)) view.push("--ro-bind", path, path);
    for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"])
      for (const one of [name, name.toLowerCase()])
        view.push("--setenv", one, PROXY);
    for (const one of ["NO_PROXY", "no_proxy"])
      view.push("--setenv", one, "localhost,127.0.0.1,::1");
    view.push("--setenv", "NODE_USE_ENV_PROXY", "1");
  } else if (existsSync("/run/dbus")) empty("/run/dbus");
  const read = reads(sandbox);
  const write = writable(sandbox);
  // One that is its own to use, or inside such a one, stays.
  for (const path of open(sandbox.alone))
    if (![...read, ...write].some((at) => within(path, at))) empty(path);
  for (const path of caches()) {
    const own = join(
      scratch,
      "cache",
      path.slice(HOME.length + 1).replaceAll("/", "-"),
    );
    mkdirSync(own, { recursive: true, mode: 0o700 });
    if (path === join(HOME, ".cache"))
      for (const name of PROGRAMS)
        if (existsSync(join(path, name)))
          mkdirSync(join(own, name), { recursive: true });
    view.push("--bind", own, path);
  }
  for (const name of PROGRAMS) {
    const path = join(HOME, ".cache", name);
    if (existsSync(path)) view.push("--ro-bind", path, path);
  }
  for (const path of TMP) view.push("--bind", temp, path);
  const all = dirname(scratch);
  // One in the folder of all sandboxes comes after that folder is emptied, and all others before.
  const bind = (inAll: boolean) => {
    const to = inAll ? out : view;
    for (const path of read)
      if (within(path, all) === inAll) to.push("--ro-bind", path, path);
    for (const path of write)
      if (within(path, all) === inAll) to.push("--bind", path, path);
  };
  // What the other sandboxes keep stays out, also of a folder around it.
  bind(false);
  empty(all, out);
  out.push("--bind", temp, temp);
  bind(true);
  view.push("--setenv", "TMPDIR", "/tmp");
  const there = [...read, ...write];
  return {
    view,
    out,
    last,
    write,
    shows: (path) =>
      sandbox.alone !== true ||
      !within(path, HOME) ||
      there.some((at) => within(path, at) || within(at, path)),
    apart: (path) =>
      TMP.some((at) => within(path, at)) &&
      !there.some((at) => within(path, at)),
  };
}

/** What programs say when they may not write somewhere. */
const REFUSED = /Read-only file system|EROFS|os error 30\b/i;
const UNREACHED =
  /Could not resolve|ENOTFOUND|EAI_AGAIN|name resolution|Name or service not known|Network is unreachable|ENETUNREACH/i;
const MISSING = /No such file or directory|ENOENT|not found|cannot access/i;

/** So that the agent asks instead of looking for a way round: said after a command the sandbox was in the way of. */
export function whyBoxed(
  folder: string | undefined,
  command: string,
  output: string,
  /** When it started. */
  since: number,
): string | undefined {
  const sandbox = sandboxOf(folder);
  if (sandbox === undefined) return undefined;
  if (sandbox.sites !== undefined) {
    const refused = refusedSites
      .filter((item) => item.scratch === sandbox.scratch && item.at >= since)
      .map((item) => item.host);
    if (refused.length > 0 || UNREACHED.test(output))
      return `[The network of this project is ${sandbox.sites.length === 0 ? "off" : `limited to ${sandbox.sites.join(", ")}`}, through the proxy in HTTPS_PROXY.${refused.length === 0 ? "" : ` Refused: ${[...new Set(refused)].join(", ")}.`} Do not look for a way round it: if the work needs a site, ask the person to add it.]`;
  }
  const named = () =>
    (
      `${command}\n${output}`.match(/(?:~|\$HOME|\/)[^\s'"`:;,)(]*/g) ?? []
    ).some(
      (path) =>
        !allows(
          sandbox,
          realSync(path.replace(/^(?:~|\$HOME)(?=\/|$)/, HOME)),
          false,
        ),
    );
  return REFUSED.test(output) || (MISSING.test(output) && named())
    ? boxNote(sandbox)
    : undefined;
}

export const boxNote = (sandbox: Sandbox): string =>
  `[Workstation runs this project's work in a sandbox. It can change ${sandbox.write.join(", ")}, /tmp and tool caches, and other folders of the person's are not there. This was the reason. Do not look for a way round it: tell the person what you need, and ask.]`;
