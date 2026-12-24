// Where Workstation Dev (scripts/dev.ts) keeps its things, and how its programs are run: inside the fence, each with a
// limit on its memory.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fenced } from "../../apps/core/src/fence/fence.ts";
import {
  caches,
  homeNow,
  knownHosts,
  NOTES,
} from "../../apps/core/src/fence/reach.ts";
import { systemProgram } from "../../apps/core/src/fence/system-programs.ts";
import { DEV_NAME } from "../../apps/core/src/shared/address.ts";
import { resolveHome } from "../../apps/core/src/storage/home.ts";

// To try these scripts beside the Dev that is in use: another folder (WORKSTATION_HOME) with other ports.
const [core, page] = (process.env.WORKSTATION_DEV_PORTS ?? "7432,5174")
  .split(",")
  .map(Number);
export const CORE_PORT = core ?? 0;
export const PAGE_PORT = page ?? 0;
export const PAGE = `http://${DEV_NAME}:${PAGE_PORT}`;
/** The most memory each program may take: this computer has run out before. */
const MEMORY = "1500M";

export const machine = resolveHome();
/** One of the copies the fence knows (`COPIES`), so agents see none of its keys. */
export const HOME = `${resolve(machine.root)}-dev`;
export const home = resolveHome(HOME);
export const short = (path: string) => path.replace(homedir(), "~");

/** The start of a command that gives what it runs a group of its own, where systemd can, with a limit unless `free`. */
export function limited(free = false): string[] {
  const program = systemProgram("systemd-run");
  if (program === undefined) return [];
  const scope = [
    ...["--user", "--scope", "--quiet", "--collect"],
    ...(free ? [] : ["-p", `MemoryMax=${MEMORY}`, "-p", "MemorySwapMax=0"]),
  ];
  try {
    execFileSync(program, [...scope, "true"], {
      stdio: "ignore",
      timeout: 5000,
    });
    return [program, ...scope, "--"];
  } catch {
    return [];
  }
}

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

/** The command line that runs one of Dev's programs inside the fence. `more` is what bubblewrap is told besides. */
export function inside(
  program: string,
  args: readonly string[],
  more: readonly string[] = withoutWindow(),
): string[] {
  const [fence, line] = fenced(program, args, {
    ...{ outlives: true, write: [HOME], open: [HOME] },
  });
  // Last, so that it goes over what the fence opens.
  line.splice(line.indexOf("--"), 0, ...ownPlaces(), ...more);
  return [fence, ...line];
}

/** What Dev's programs find in their environment: this one's, without another Workstation's settings in it. */
export function environment(): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([key]) => !/^(WORKSTATION_|WATCH_|npm_|NODE_OPTIONS$)/.test(key),
      ),
    ),
    TMPDIR: "/tmp",
    WORKSTATION_HOME: HOME,
  };
}
