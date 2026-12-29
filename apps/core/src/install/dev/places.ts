// Where Workstation Dev keeps its things, and how its programs run: inside the fence, where they can change
// ~/.workstation-dev and nothing else, neither the code nor anything of the installed Workstation's. pitchfork.toml says
// what runs; this holds what only Workstation knows (docs/develop/parts.md, "Workstation Dev").
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  dataUserHome,
  guardedOf,
  resolveDataFolder,
  resolveHome,
} from "../../base/storage/home.ts";
import { scoped } from "../../computer/machine/memory-limit.ts";
import { fenced, openFence } from "../../safety/fence/fence.ts";
import { guard } from "../../safety/fence/guard.ts";
import {
  caches,
  homeNow,
  knownHosts,
  NOTES,
} from "../../safety/fence/reach.ts";

/** The most memory that Core and the page may take together, with what they start: this computer has run out before. */
const MEMORY = "3G";

const machine = resolveHome();
/** One of the copies the fence knows (`COPIES`), so agents see none of its keys. */
export const HOME = `${resolve(machine.root)}-dev`;
export const home = resolveHome(HOME);

/** What the desktop app keeps, and the way it asks for a link to be opened (window.ts). */
export const KEPT = home.desktop;

/**
 * What Dev has in place of the caches and temporary folders that the fence leaves open. Any program here can run commands
 * through it, also one whose sandbox keeps it from those. A socket put in /tmp later, as by tmux, is not there either.
 */
function ownPlaces(): string[] {
  const at = (path: string, name: string) => {
    const own = join(HOME, name);
    mkdirSync(own, { recursive: true, mode: 0o700 });
    return ["--bind", own, path];
  };
  return [
    ...caches().flatMap((path) =>
      at(path, join("caches", relative(homeNow(), path))),
    ),
    ...["/tmp", "/var/tmp"].flatMap((path) => at(path, "tmp")),
    ...[...NOTES.map((name) => join(homeNow(), name)), knownHosts()]
      .filter(existsSync)
      .flatMap((path) => ["--ro-bind", path, path]),
  ];
}

/**
 * The desktop app has a way to the screen, on which a program could type a yes of the owner's. So the programs that agents
 * can use, Core and the page's server, cannot change that app, nor see what it keeps.
 */
function withoutWindow(): string[] {
  for (const path of [home.app, KEPT])
    mkdirSync(path, { recursive: true, mode: 0o700 });
  return ["--ro-bind", home.app, home.app, "--tmpfs", KEPT];
}

/** Opens the fence for a program that runs apart from Core. Without it the code in development could change anything. */
export async function openDev(): Promise<void> {
  guard(
    guardedOf(machine, await resolveDataFolder(machine, dataUserHome(machine))),
  );
  const fence = await openFence();
  if (!fence.on) throw new Error(`The fence does not work here: ${fence.why}.`);
}

/** The command line that runs one of Dev's programs inside the fence. `more` is what bubblewrap is told besides. */
export function inside(
  program: string,
  args: readonly string[],
  more: readonly string[] = withoutWindow(),
): [program: string, args: string[]] {
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  const [fence, line] = fenced(program, args, {
    ...{ outlives: true, write: [HOME], open: [HOME] },
  });
  const end = line.indexOf("--");
  if (end < 0) throw new Error("Workstation Dev runs only inside the fence.");
  // Last, so that it goes over what the fence opens. The folder once more, as it may be in a temporary one (tests).
  line.splice(end, 0, ...ownPlaces(), "--bind", HOME, HOME, ...more);
  return [fence, line];
}

/** What Dev's programs find in their environment: this one's, without another Workstation's settings in it. */
export function environment(): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) =>
          !/^(WORKSTATION_|WATCH_|PITCHFORK_|npm_|NODE_OPTIONS$)/.test(key),
      ),
    ),
    TMPDIR: "/tmp",
    WORKSTATION_HOME: HOME,
    WORKSTATION_DEV: HOME,
    // Whoever reaches the process manager can start programs where it runs. So it runs in here too, and the folder of
    // its socket is one that no agent sees.
    PITCHFORK_STATE_DIR: join(home.logs, "pitchfork"),
  };
}

type Ran = { code: number; output: string };

/** Runs a command in Dev's fence and waits for it. What it leaves running stays there, and lives on. */
export function runInDev(
  program: string,
  args: readonly string[],
  { cwd, shown = false }: { cwd: string; shown?: boolean },
): Promise<Ran> {
  const [fence, line] = inside(program, args);
  const [first, before] = scoped(fence, MEMORY);
  return new Promise((done, fail) => {
    const child = spawn(first, [...before, ...line], {
      cwd,
      env: environment(),
      stdio: shown ? "inherit" : ["ignore", "pipe", "pipe"],
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream?.setEncoding("utf8").on("data", (part) => {
        output += part;
      });
    child.once("error", fail);
    // Not "close": what lives on may hold its output open.
    child.once("exit", (code) => done({ code: code ?? 1, output }));
  });
}
